'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { DeepDiagnosticService } from '@/services/deepDiagnostic'
import { hasCompletedDiagnostic } from '@/lib/diagnosticStatus'
import { useRouterContext } from '@/contexts/RouterContext'
import { ContinuedFromConsole } from '@/components/routing/ContinuedFromConsole'
import GrainHeader from '@/components/ui/GrainHeader'
import PoweredByAether from '@/components/ui/PoweredByAether'
import HeroPromptNote from '@/components/diagnostics/HeroPromptNote'
import FreeDiagnosticsOverview from '@/components/diagnostics/free/FreeDiagnosticsOverview'
import { useIsFreeAccount } from '@/hooks/usePlanAccess'
import { useLocaleContext } from '@/hooks/useLocale'
import styles from './diagnostics.module.css'

const COPY = {
  en: {
    description: 'See how your business runs today and what is worth improving first.',
    ready: 'Report ready', progress: 'In progress', fresh: 'Four phases',
    body: 'Questions about your goals, data, risks and bottlenecks. Your answers become a full business operations report with projected savings and ROI.',
    view: 'View full report', retake: 'Retake diagnostic', resume: 'Continue diagnostic',
  },
  id: {
    description: 'Lihat bagaimana bisnis Anda berjalan hari ini dan apa yang layak dibenahi lebih dulu.',
    ready: 'Laporan siap', progress: 'Sedang berjalan', fresh: 'Empat fase',
    body: 'Pertanyaan tentang tujuan, data, risiko, dan hambatan bisnis Anda. Jawaban Anda menjadi laporan operasional lengkap dengan proyeksi penghematan dan ROI.',
    view: 'Lihat laporan lengkap', retake: 'Ulangi diagnostik', resume: 'Lanjutkan diagnostik',
  },
}

/**
 * Free accounts get the free analysis as the primary action and the Deep
 * Diagnostic shown locked. Everyone else (and the plan still loading) keeps
 * the Deep Diagnostic page below.
 */
export default function DiagnosticsPage() {
  const isFree = useIsFreeAccount()
  if (isFree) return <FreeDiagnosticsOverview />
  return <DeepDiagnosticsPage />
}

function DeepDiagnosticsPage() {
  const [deepDiagnosticCompleted, setDeepDiagnosticCompleted] = useState(false)
  const [deepDiagnosticInProgress, setDeepDiagnosticInProgress] = useState(false)
  const [routingNotice, setRoutingNotice] = useState<string | null>(null)
  const t = useTranslations('diagnostics')
  const { locale } = useLocaleContext()
  const c = COPY[locale === 'id' ? 'id' : 'en']

  const { pendingContext, clearPendingContext } = useRouterContext()

  useEffect(() => {
    if (!pendingContext) return
    if (Date.now() - pendingContext.timestamp > 5 * 60 * 1000) {
      clearPendingContext()
      return
    }
    if (pendingContext.targetRoute !== 'diagnostic') return
    // Standard fetch-on-mount / sync-from-prop / hydrate-after-mount pattern
    // (functionally correct in this pre-Suspense/pre-React-Query codebase) —
    // not restructuring this component's data flow to satisfy the newer
    // React Compiler style rule; see other documented instances of this.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRoutingNotice(pendingContext.aiReplySummary || pendingContext.triggerMessage)
    clearPendingContext()
  }, [pendingContext, clearPendingContext])

  useEffect(() => {
    // Deep diagnostic status — check for completed result context
    const deepContext = localStorage.getItem('aivory_diagnostic_context')
    if (deepContext) {
      // Standard fetch-on-mount / sync-from-prop / hydrate-after-mount pattern
      // (functionally correct in this pre-Suspense/pre-React-Query codebase) —
      // not restructuring this component's data flow to satisfy the newer
      // React Compiler style rule; see other documented instances of this.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setDeepDiagnosticCompleted(true)
    } else {
      // Check if in-progress (has saved progress but no result yet)
      const progress = DeepDiagnosticService.loadProgress()
      if (progress) {
        setDeepDiagnosticInProgress(true)
      }
    }

    // The local cache can be empty on a fresh browser while the account has a
    // saved result — confirm against the server.
    let cancelled = false
    hasCompletedDiagnostic().then(done => {
      if (done && !cancelled) {
        setDeepDiagnosticCompleted(true)
        setDeepDiagnosticInProgress(false)
      }
    })
    return () => { cancelled = true }
  }, [])

  return (
    <div className={`${styles.pageContainer} font-manrope`}>
      <div className={styles.pageContent}>
        {routingNotice !== null && (
          <ContinuedFromConsole
            summary={routingNotice}
            onDismiss={() => setRoutingNotice(null)}
          />
        )}
        <header className={styles.pageHeader} data-tour="diag-header">
          <h1 className={styles.pageTitle}>{t('title')}</h1>
          <p className={styles.pageDescription}>
            {c.description}
          </p>
        </header>

        <HeroPromptNote />

        {/* Deep Diagnostic: one grainy-gradient hero card with the status and the next action */}
        <div data-tour="diag-hero">
        <GrainHeader world="harbour" quiet className="rounded-2xl p-7 md:p-10 shadow-[0_12px_40px_rgba(0,0,0,0.35)]">
          <div className="relative z-10 flex flex-col gap-7 md:flex-row md:items-end md:justify-between">
            <div className="max-w-xl">
              <span className="block text-[13px] font-medium text-white/60 mb-2">
                {deepDiagnosticCompleted ? c.ready : deepDiagnosticInProgress ? c.progress : c.fresh}
              </span>
              <h2 className="text-white" style={{ fontSize: 30, fontWeight: 600, lineHeight: 1.2, letterSpacing: '-0.4px', margin: '0 0 12px' }}>
                {t('deepDiagnostic')}
              </h2>
              <p style={{ fontSize: 15, fontWeight: 400, color: 'rgba(255,255,255,0.78)', lineHeight: 1.6, margin: 0 }}>
                {c.body}
              </p>
              <PoweredByAether className="mt-6" />
            </div>

            <div className="flex flex-wrap gap-3 shrink-0">
              {deepDiagnosticCompleted ? (
                <>
                  <Link href="/diagnostics/deep/final-result" data-tour="diag-start" className={styles.heroPrimary}>{c.view}</Link>
                  <Link href="/diagnostics/deep" className={styles.heroGhost}>{c.retake}</Link>
                </>
              ) : deepDiagnosticInProgress ? (
                <Link href="/diagnostics/deep" data-tour="diag-start" className={styles.heroPrimary}>{c.resume}</Link>
              ) : (
                <Link href="/diagnostics/deep" data-tour="diag-start" className={styles.heroPrimary}>{t('startDeep')}</Link>
              )}
            </div>
          </div>
        </GrainHeader>
        </div>
      </div>
    </div>
  )
}
