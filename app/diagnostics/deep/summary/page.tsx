'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { PhaseId, PhaseData, DeepDiagnosticQuestion } from '@/types/deepDiagnostic'
import { DEEP_DIAGNOSTIC_PHASES } from '@/constants/deepDiagnosticQuestions'
import { ID_PHASE_COPY, ID_QUESTION_COPY } from '@/constants/deepDiagnosticQuestionsId'
import { DeepDiagnosticService, buildDiagnosticContext, ensureLiveRates } from '@/services/deepDiagnostic'
import { processEngineMode } from '@/lib/processEngineMode'
import { fetchProcessMatches } from '@/lib/processExtraction'
import { normalizeWebsiteInput } from '@/lib/websiteUrl'
import { useLocaleContext } from '@/hooks/useLocale'
import type { DiagnosticAnswers } from '@/types/diagnostic'
import { maturityLevelLabel } from '@/lib/readinessNarrative'
import { detectContradictions } from '@/lib/diagnosticContradictions'
import AnswerChecks from '@/components/diagnostics/AnswerChecks'
import type { SpreadsheetQuality } from '@/lib/spreadsheetQuality'
import type { SopProfile } from '@/lib/sopEvidence'
import styles from './summary.module.css'

const PHASE_ORDER: PhaseId[] = [
  'business_objective_kpi',
  'data_process_readiness',
  'risk_constraints',
  'ai_opportunity_mapping',
]

// Displays the stored (canonical, English) answer using its translated label
// when one exists — the underlying value itself is never altered.
function formatAnswer(value: any, question: DeepDiagnosticQuestion, locale: 'en' | 'id'): string {
  if (value === undefined || value === null || value === '') return ''
  const t = locale === 'id' ? ID_QUESTION_COPY[question.id] : undefined
  const translateOne = (v: any): string => {
    if (t?.options && question.options) {
      const idx = question.options.indexOf(v)
      if (idx >= 0 && t.options[idx]) return t.options[idx]
    }
    return String(v)
  }
  if (question.type === 'number' && Number.isFinite(Number(value))) return Number(value).toLocaleString(locale === 'id' ? 'id-ID' : 'en-GB')
  // The stored option may hold a long dash ("IDR — Rupiah"); on screen it reads as a colon, like in the form.
  return (Array.isArray(value) ? value.map(translateOne).join(', ') : translateOne(value)).replace(/\s+—\s+/g, ': ')
}

/** All answers across the four phases as one flat record (the shape the scorer and the checks read). */
function flattenPhases(phaseData: Record<PhaseId, PhaseData>): Record<string, unknown> {
  const flat: Record<string, unknown> = {}
  for (const id of PHASE_ORDER) Object.assign(flat, phaseData[id]?.responses ?? {})
  return flat
}

export default function SummaryPage() {
  const router = useRouter()
  const { locale, setLocale } = useLocaleContext()
  const [phaseData, setPhaseData] = useState<Record<PhaseId, PhaseData> | null>(null)
  const [companyName, setCompanyName] = useState('demo_org')
  const [websiteUrl, setWebsiteUrl] = useState('')
  const [documentText, setDocumentText] = useState('')
  const [spreadsheetQuality, setSpreadsheetQuality] = useState<SpreadsheetQuality | null>(null)
  const [sopProfiles, setSopProfiles] = useState<SopProfile[]>([])
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const progress = DeepDiagnosticService.loadProgress()
    if (!progress) {
      router.push('/diagnostics/deep')
      return
    }
    // Standard fetch-on-mount / sync-from-prop / hydrate-after-mount pattern
    // (functionally correct in this pre-Suspense/pre-React-Query codebase) —
    // not restructuring this component's data flow to satisfy the newer
    // React Compiler style rule; see other documented instances of this.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPhaseData(progress.phases)
    if (progress.companyName?.trim()) setCompanyName(progress.companyName.trim())
    if (progress.websiteUrl?.trim()) setWebsiteUrl(progress.websiteUrl.trim())
    if (progress.documentText?.trim()) setDocumentText(progress.documentText)
    if (progress.spreadsheetQuality) setSpreadsheetQuality(progress.spreadsheetQuality)
    if (progress.sopProfiles?.length) setSopProfiles(progress.sopProfiles)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Opens the first answer of that phase for editing, on the saved progress.
  const handleEditPhase = (phaseId?: PhaseId) => {
    const responses = phaseId ? phaseData?.[phaseId]?.responses ?? {} : {}
    const first = DEEP_DIAGNOSTIC_PHASES.find(p => p.id === phaseId)?.questions.find(q => responses[q.id] !== undefined && responses[q.id] !== '')
    router.push(first ? `/diagnostics/deep?step=${encodeURIComponent(first.id)}` : '/diagnostics/deep')
  }

  const handleSubmit = async () => {
    if (!phaseData) return
    setIsSubmitting(true)
    setError(null)

    // Fetch live FX rates before the ROI computation below — best-effort;
    // buildDiagnosticContext falls back to the static snapshot if this fails.
    await ensureLiveRates()

    try {
      const phases = PHASE_ORDER.reduce((acc, id) => {
        acc[id] = phaseData[id]?.responses ?? {}
        return acc
      }, {} as Record<PhaseId, Record<string, any>>)

      // Build the deterministic DiagnosticContext FIRST (it writes the report
      // to localStorage/Postgres for the final-result page) so its official
      // score and maturity can be handed to the AI analysis — the narrative
      // must never name a different score or stage than the report shows.
      const flattenedAnswers: DiagnosticAnswers = {}
      for (const phaseId of PHASE_ORDER) {
        Object.assign(flattenedAnswers, phaseData[phaseId]?.responses ?? {})
      }
      flattenedAnswers['companyName'] = companyName
      // v1 waits for the matcher, because the report is built and saved once. Shadow only triggers the call: the
      // bridge logs ids and timing, and the report never sees the answer.
      const engine = processEngineMode()
      const matching = engine === 'off' ? null : fetchProcessMatches(flattenedAnswers)
      const { scores } = buildDiagnosticContext(flattenedAnswers, {
        processMatches: engine === 'v1' ? await matching : null,
        spreadsheetQuality,
        sopProfiles,
        hasWebsite: !!normalizeWebsiteInput(websiteUrl),
        hasDocument: !!documentText.trim(),
      })
      const phasesWithContext = {
        ...phases,
        // Read by vps-bridge lib/diagnosticQueue.js (splitReportContext);
        // rides inside `phases` so the bridge's enqueue route needs no change.
        _report_context: {
          score: scores.composite,
          maturity_level: scores.maturityLevel,
          maturity_label_id: maturityLevelLabel(scores.maturityLevel, 'id'),
        },
        // Optional company website (ADR-022). Same smuggling trick as above;
        // vps-bridge strips it and only passes a validated profile to the model.
        ...(normalizeWebsiteInput(websiteUrl) ? { _website_url: normalizeWebsiteInput(websiteUrl) } : {}),
        // Optional attached document: text only, handled by the bridge exactly like scraped website text.
        ...(documentText.trim() ? { _document_text: documentText } : {}),
      } as Record<PhaseId, Record<string, any>>

      // AI analysis is best-effort: if the LLM path fails, the user still gets
      // the full deterministic report (scores/ROI are computed locally anyway).
      try {
        const result = await DeepDiagnosticService.submitDiagnostic(companyName, phasesWithContext)
        DeepDiagnosticService.saveResult(result)
      } catch (llmErr) {
        console.warn('[DeepDiagnostic] AI analysis failed — continuing with local report:', llmErr)
        DeepDiagnosticService.clearResult()
      }

      router.push('/diagnostics/deep/final-result')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Submission failed. Please try again.')
      setIsSubmitting(false)
    }
  }

  if (!phaseData) {
    return (
      <div className={styles.loadingContainer}>
        <div className={styles.spinner} aria-label={locale === 'id' ? 'Memuat...' : 'Loading...'} />
      </div>
    )
  }

  return (
    <div className={styles.pageContainer}>
      <header className={`${styles.pageHeader} ${styles.shell}`}>
        <div className={styles.languageSwitcherRow}>
          <label htmlFor="assessment-lang-summary" className={styles.languageSwitcherLabel}>
            {locale === 'id' ? 'Bahasa' : 'Language'}
          </label>
          <select
            id="assessment-lang-summary"
            className={styles.languageSwitcher}
            value={locale}
            onChange={(e) => setLocale(e.target.value as 'en' | 'id')}
          >
            <option value="en">English</option>
            <option value="id">Bahasa Indonesia</option>
          </select>
        </div>
        <h1 className={styles.pageTitle}>{locale === 'id' ? 'Tinjau Jawaban Anda' : 'Review Your Answers'}</h1>
        <p className={styles.pageSubtitle}>
          {locale === 'id'
            ? 'Luangkan waktu sejenak untuk meninjau sebelum kami menganalisis operasional bisnis Anda.'
            : 'Take a moment to review before we analyse your business operations.'}
        </p>
      </header>

      <main className={`${styles.mainContent} ${styles.shell}`}>
        {DEEP_DIAGNOSTIC_PHASES.map((phase, index) => {
          const data = phaseData[phase.id]
          const responses = data?.responses ?? {}
          const phaseCopy = locale === 'id' ? ID_PHASE_COPY[phase.id] : undefined
          const displayPhaseTitle = phaseCopy?.title ?? phase.title
          const phaseLabel = locale === 'id' ? `Fase ${index + 1}` : `Phase ${index + 1}`
          const editLabel = locale === 'id' ? `Ubah Fase ${index + 1}` : `Edit Phase ${index + 1}`

          return (
            <div key={phase.id} className={styles.phaseCard}>
              <div className={styles.phaseCardHeader}>
                <div className={styles.phaseCardMeta}>
                  <h2 className={styles.phaseTitle}>
                    <span className={styles.srOnly}>{phaseLabel}: </span>
                    {displayPhaseTitle}
                  </h2>
                </div>
                <button
                  className={styles.editButton}
                  onClick={() => handleEditPhase(phase.id)}
                  aria-label={`${editLabel}: ${displayPhaseTitle}`}
                >
                  {editLabel}
                </button>
              </div>

              <div className={styles.qaList}>
                {phase.questions.map(question => {
                  const answer = formatAnswer(responses[question.id], question, locale)
                  if (!answer) return null
                  const questionCopy = locale === 'id' ? ID_QUESTION_COPY[question.id] : undefined
                  return (
                    <div key={question.id} className={styles.qaItem}>
                      <p className={styles.questionLabel}>{questionCopy?.question ?? question.question}</p>
                      <p className={styles.answerText}>{answer}</p>
                    </div>
                  )
                })}
              </div>
            </div>
          )
        })}

        <AnswerChecks
          items={detectContradictions(flattenPhases(phaseData))}
          locale={locale === 'id' ? 'id' : 'en'}
          variant="review"
          onEdit={() => handleEditPhase()}
        />

        {error && (
          <div className={styles.errorBox} role="alert">
            <p className={styles.errorMessage}>{error}</p>
            <button
              className={styles.retryButton}
              onClick={handleSubmit}
              disabled={isSubmitting}
            >
              {locale === 'id' ? 'Coba Lagi' : 'Retry'}
            </button>
          </div>
        )}

        <div className={styles.submitRow}>
         <div className={styles.submitInner}>
          <p className={styles.submitHint}>
            {locale === 'id' ? 'Mengirim memakai satu jatah diagnostik.' : 'Submitting uses one diagnostic run.'}
          </p>
          <button
            className={styles.submitButton}
            onClick={handleSubmit}
            disabled={isSubmitting}
            aria-busy={isSubmitting}
          >
            {isSubmitting ? (
              <>
                <span className={styles.buttonSpinner} aria-hidden="true" />
                {locale === 'id' ? 'Mengirim…' : 'Submitting…'}
              </>
            ) : (
              locale === 'id' ? 'Kirim Diagnostik' : 'Submit Diagnostic'
            )}
          </button>
         </div>
        </div>
      </main>
    </div>
  )
}
