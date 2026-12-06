'use client'

import { useState, useEffect, useRef, Fragment } from 'react'
import { ArrowRight } from 'lucide-react'
import { useRouter } from 'next/navigation'
import type { DiagnosticContext } from '@/types/diagnostic'
import { upgradeDiagnosticContext, DeepDiagnosticService, getROISensitivity, humanizeAnswerId } from '@/services/deepDiagnostic'
import HeaderBar from '@/components/result/HeaderBar'
import ScoreRing from '@/components/result/ScoreRing'
import RadarChart from '@/components/result/RadarChart'
import DimensionBenchmarkBars from '@/components/result/DimensionBenchmarkBars'
import DimensionDrivers from '@/components/result/DimensionDrivers'
import HistorySparkline from '@/components/result/HistorySparkline'
import ROIMetricTile from '@/components/result/ROIMetricTile'
import ROISensitivityTornado from '@/components/result/ROISensitivityTornado'
import EfficiencyWhatIfSlider from '@/components/result/EfficiencyWhatIfSlider'
import OpportunityMatrix from '@/components/result/OpportunityMatrix'
import OpportunityCard from '@/components/result/OpportunityCard'
import RiskCard from '@/components/result/RiskCard'
import LoadingState from '@/components/result/LoadingState'
import ErrorCard from '@/components/result/ErrorCard'
import { localizeLlmResult } from '@/lib/llmResultLocale'
import { buildWebsiteInsightsView } from '@/lib/websiteInsightsView'
import AnswerChecks from '@/components/diagnostics/AnswerChecks'
import FigureOrigins from '@/components/diagnostics/FigureOrigins'
import DataQuality from '@/components/diagnostics/DataQuality'
import EvidenceGaps from '@/components/diagnostics/EvidenceGaps'
import TeamSizeNeeded from '@/components/result/TeamSizeNeeded'
import { buildNetVerdict } from '@/lib/netVerdict'
import { buildPlanComparison } from '@/lib/planComparison'
import { hasRunningCost } from '@/lib/runningCost'
import { formatRoi } from '@/lib/roiDisplay'
import { describeTeamHours } from '@/lib/teamHours'
import { unpricedCount, pricedOnlyTag } from '@/lib/pricedCostsOnly'
import { buildProcessIncrements, formatIncrementsSummary } from '@/lib/processIncrements'

import { splitBold } from '@/lib/boldMarkup'
import { STARTER_PACKAGE_PRICE_USD } from '@/lib/tiers'
import SectionNavRail from '@/components/result/SectionNavRail'
import AdvisoryContactModal from '@/components/result/AdvisoryContactModal'
import {
  formatLocalAmount,
  formatPercent,
  formatMonths,
  formatPaybackCapped,
  humanizeDimensionKey,
  parseCurrencyCode,
  type CurrencyCode,
} from '@/lib/resultFormatters'
import { getRoiHorizonYears, roiLabel, npvLabel, horizonNote } from '@/lib/roiHorizon'
import { getInvestmentThresholds, thresholdTestLabel, THRESHOLD_WINDOW_YEARS, TARGET_PAYBACK_MONTHS } from '@/lib/investmentThresholds'
import { ensureLiveRates, getFxAsOfLabel, getRate } from '@/lib/liveRates'
import { selectSoftwareForContext, formatPick, aivoryIntegrationLabel } from '@/lib/softwareCatalog'
import { getLabourBenchmark } from '@/lib/currencyBands'
import { netPaybackNotReachedLabel } from '@/lib/resultFormatters'
import { buildInvestmentComparison, investmentComparisonExplanation, CEILING_PAYBACK_MONTHS } from '@/lib/investmentComparison'
import { buildRequiredInvestmentView, isRequiredBasis } from '@/lib/requiredInvestmentView'
import { buildCapacityValueView } from '@/lib/capacityValueView'
import { getIndustryBenchmark, formatVsMedian } from '@/lib/industryBenchmarks'
import { computeDelta, compositeSeries } from '@/lib/diagnosticHistory'
import type { DiagnosticHistoryEntry } from '@/types/diagnostic'
import {
  buildVerdictNarrative,
  buildFirstMoves,
  buildLeadershipClause,
  buildExecutiveSummary,
  buildExecutiveInsight,
  buildAiEnablement,
  buildDimensionSpreadCaption,
  buildOpportunityMatrixCaption,
  buildRoiTilesCaption,
  buildRiskRegisterCaption,
  buildFoldedConstraintNote,
  buildEvidenceUsed,
  buildConfidenceReasoning,
  maturityLevelLabel,
  DIM_CONSEQUENCE_CHAINS,
  DIM_LABELS,
  buildOperationalHealthPlainLanguage,
  GLOSSARY_TERMS,
  buildMethodologyIntro,
  buildFinancialTermsNote,
  buildConsequenceNarrative,
} from '@/lib/readinessNarrative'
import { quantifyPainPoints, formatPainPointHours, displayPainPointCost } from '@/lib/bottleneckQuantification'
import { useLocaleContext } from '@/hooks/useLocale'
import styles from './final-result.module.css'

function formatElapsed(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60)
  const s = totalSeconds % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

// TODO: add schema version field to DiagnosticContext for forward compatibility
function validateContext(raw: unknown): DiagnosticContext | null {
  if (raw === null || typeof raw !== 'object') return null
  const obj = raw as Record<string, unknown>

  const requiredKeys = ['company', 'calculations', 'scores', 'opportunities', 'risks', 'qualitative']
  for (const key of requiredKeys) {
    if (!(key in obj)) return null
  }

  if (!Array.isArray(obj.opportunities)) return null
  if (!Array.isArray(obj.risks)) return null
  if (typeof obj.scores !== 'object' || obj.scores === null) return null
  if (typeof obj.calculations !== 'object' || obj.calculations === null) return null
  if (typeof obj.qualitative !== 'object' || obj.qualitative === null) return null
  if (typeof obj.company !== 'string') return null

  return raw as DiagnosticContext
}

type PageState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'loaded'; context: DiagnosticContext }

const fmtRoi = (v: number | null | undefined, locale: 'en' | 'id' = 'en'): string => formatRoi(v, locale)

export default function FinalResultPage() {
  const router = useRouter()
  const { locale, setLocale } = useLocaleContext()
  const [state, setState] = useState<PageState>({ status: 'loading' })
  const [highlightedId, setHighlightedId] = useState<string | null>(null)
  const [llmResult, setLlmResult] = useState<Record<string, any> | null>(null)
  // Phase E1.3/E2.3 — assessment history for the delta chip + sparkline.
  // Defaults to [] so signed-out/no-history/fetch-failure all render
  // identically to "nothing to show" without any extra loading state.
  const [history, setHistory] = useState<DiagnosticHistoryEntry[]>([])

  const [isExportingPdf, setIsExportingPdf] = useState(false)
  const [isGeneratingBlueprint, setIsGeneratingBlueprint] = useState(false)
  const [isAdvisoryModalOpen, setIsAdvisoryModalOpen] = useState(false)
  const [blueprintPercent, setBlueprintPercent] = useState(0)
  const [blueprintElapsedSec, setBlueprintElapsedSec] = useState(0)
  const blueprintTickRef = useRef<NodeJS.Timeout | null>(null)

  const handleGenerateBlueprint = async () => {
    if (state.status !== 'loaded') {
      router.push('/blueprint')
      return
    }
    try {
      setIsGeneratingBlueprint(true)
      setBlueprintPercent(0)
      setBlueprintElapsedSec(0)
      if (blueprintTickRef.current) clearInterval(blueprintTickRef.current)
      blueprintTickRef.current = setInterval(() => setBlueprintElapsedSec((s) => s + 1), 1000)
      // The readiness score is the deterministic composite only — the same
      // number the page, PDF and history show. Attach the AI analysis
      // narrative so blueprint generation can build on it.
      const diagnosticData = {
        ...state.context,
        ...(llmResult ? {
          ai_analysis: {
            summary: (llmResult as any).narrative_summary ?? (llmResult as any).narrative ?? null,
            strengths: (llmResult as any).strengths ?? null,
            constraints: (llmResult as any).primary_constraints ?? null,
            automation_opportunities: (llmResult as any).automation_opportunities ?? null,
            recommended_next_step: (llmResult as any).recommended_next_step ?? null,
          },
        } : {}),
      }
      const diagnosticId = (diagnosticData as any).id || 'current'

      // organizationId omitted → the service derives the signed-in user's id
      await DeepDiagnosticService.generateBlueprint(
        diagnosticId,
        undefined,
        diagnosticData.qualitative?.primaryObjective || 'Business operations improvement',
        diagnosticData,
        locale,
        (progress) => setBlueprintPercent(progress.percent)
      )

      router.push('/blueprint')
    } catch (err) {
      console.error('Failed to generate blueprint:', err)
      alert(locale === 'id' ? 'Gagal membuat blueprint. Silakan coba lagi.' : 'Failed to generate blueprint. Please try again.')
    } finally {
      if (blueprintTickRef.current) clearInterval(blueprintTickRef.current)
      blueprintTickRef.current = null
      setIsGeneratingBlueprint(false)
    }
  }

  useEffect(() => {
    try {
      // Standard fetch-on-mount / sync-from-prop / hydrate-after-mount pattern
      // (functionally correct in this pre-Suspense/pre-React-Query codebase) —
      // not restructuring this component's data flow to satisfy the newer
      // React Compiler style rule; see other documented instances of this.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setLlmResult(DeepDiagnosticService.loadResult() as unknown as Record<string, any> | null)
    } catch { /* AI analysis is optional — never block the report */ }
  }, [])

  useEffect(() => () => {
    if (blueprintTickRef.current) clearInterval(blueprintTickRef.current)
  }, [])

  // Phase E1.3 — fetch history independently of the main context load; it's
  // a secondary signal (delta chip + sparkline), so it must never block or
  // gate rendering of the primary report. Signed-out/error → stays [].
  useEffect(() => {
    let cancelled = false
    import('@/lib/reportStorage')
      .then(({ loadDiagnosticHistory }) => loadDiagnosticHistory())
      .then((entries) => { if (!cancelled) setHistory(entries) })
      .catch(() => { /* already degrades to [] inside loadDiagnosticHistory */ })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    const loadContext = async () => {
      const findIndustryHint = (): string | undefined => {
        try {
          const progress = DeepDiagnosticService.loadProgress()
          if (!progress?.phases) return undefined
          for (const phase of Object.values(progress.phases)) {
            const rec = phase as unknown as Record<string, unknown>
            // Each phase is PhaseData { completed, responses } — the answer
            // lives under `responses`, not on the phase object itself.
            const responses = rec?.responses as Record<string, unknown> | undefined
            if (responses && typeof responses.industry === 'string' && responses.industry) {
              return responses.industry
            }
          }
        } catch { /* ignore */ }
        return undefined
      }
      // Fetch live FX before upgradeDiagnosticContext may recompute ROI —
      // best-effort; the static snapshot is the fallback.
      await ensureLiveRates()
      // Try the per-user Postgres row first (keyed by the signed-in user's
      // JWT inside reportStorage), fall back to localStorage
      let raw: string | null = null
      try {
        const { loadDiagnosticContext } = await import('@/lib/reportStorage')
        const remoteCtx = await loadDiagnosticContext()
        if (remoteCtx) {
          const context = validateContext(remoteCtx)
          if (context) {
            setState({ status: 'loaded', context: upgradeDiagnosticContext(context, findIndustryHint()) })
            return
          }
        }
      } catch {
        // Server storage unavailable — fall through to localStorage
      }

      // localStorage fallback
      raw = localStorage.getItem('aivory_diagnostic_context')
      if (!raw) {
        router.push('/diagnostics/deep')
        return
      }
      let parsed: unknown
      try {
        parsed = JSON.parse(raw)
      } catch (e) {
        setState({ status: 'error', message: locale === 'id' ? 'Gagal membaca data diagnostik. Silakan jalankan diagnostik lagi.' : 'Failed to parse diagnostic data. Please run the diagnostic again.' })
        return
      }
      const context = validateContext(parsed)
      if (!context) {
        setState({ status: 'error', message: locale === 'id' ? 'Data diagnostik rusak atau tidak lengkap. Silakan jalankan diagnostik lagi.' : 'Diagnostic data is malformed or incomplete. Please run the diagnostic again.' })
        return
      }
      setState({ status: 'loaded', context: upgradeDiagnosticContext(context, findIndustryHint()) })
    }
    loadContext()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (state.status === 'loading') return <LoadingState locale={locale} />
  if (state.status === 'error') return <ErrorCard message={state.message} locale={locale} />

  const { context } = state
  const { scores, calculations, qualitative } = context
  // Bahasa Indonesia phase 2 — prefer the Indonesian-composed arrays when the
  // stored context has them (contexts created after this feature shipped);
  // fall back to the English fields for older contexts, so the report never
  // renders broken/blank for legacy data (graceful degradation, matching the
  // existing `scoreDrivers?` convention in types/diagnostic.ts).
  const opportunities = (locale === 'id' && context.opportunitiesId) ? context.opportunitiesId : context.opportunities
  const risks = (locale === 'id' && context.risksId) ? context.risksId : context.risks
  const roomForImprovement = (locale === 'id' && context.roomForImprovementId) ? context.roomForImprovementId : context.roomForImprovement
  // AI analysis in the report's language (EN top-level, ID under
  // translations.id since 2026-10-10; older results stay English + notice).
  const llmView = localizeLlmResult(llmResult, locale)
  const webView = buildWebsiteInsightsView(llmView, locale)
  const scoreDriversLocalized = (locale === 'id' && context.scoreDriversId) ? context.scoreDriversId : context.scoreDrivers

  const handleDownloadPdf = async () => {
    setIsExportingPdf(true)
    try {
      // llmResult must be forwarded too — without it the PDF silently drops
      // the entire Business Operations Analysis section the user sees on this page.
      // Loaded on click: the PDF generator carries ~0.9MB of inline cover
      // assets (lib/pdfAssets.ts) that the page itself never needs.
      const { exportReportToPdf } = await import('@/lib/pdfExport')
      await exportReportToPdf(context.company, context, llmView, locale)
    } catch (error) {
      console.error('Failed to generate PDF', error)
    } finally {
      setIsExportingPdf(false)
    }
  }

  // Bug 1 fix: derive currency from context, never hardcode IDR.
  // The *Local calculation fields are ALREADY converted to the display
  // currency at compute time, so they must be formatted without a second
  // conversion — formatLocalAmount, not formatCurrency. (The old fmtCurrency
  // here multiplied by the FX rate again, inflating IDR figures 15,600×.)
  const currencyCode: CurrencyCode = parseCurrencyCode(context.currency)
  const fmtLocal = (v: number | null | undefined) => formatLocalAmount(v, currencyCode, locale)

  // Phase E1.4 — tornado-chart sensitivity data. Pure, display-only
  // re-evaluation of calculateROI at the efficiency factor's scenario
  // bounds; never touches `context.calculations`.
  const roiSensitivity = getROISensitivity(context, locale)

  // Phase 2.3 — Confidence display: inverts calculations.missingInputs (already
  // computed by calculateROI) into a "known vs not provided" reasoning line.
  const confidenceReasons = buildConfidenceReasoning(calculations.missingInputs, locale)

  // Bug 1 fix: support both new *Local field names and legacy *IDR names from
  // stored DiagnosticContext objects that were saved before this fix was deployed.
  const totalAnnualSavingsLocal =
    calculations.totalAnnualSavingsLocal ?? calculations.totalAnnualSavingsIDR ?? null
  const annualLaborSavingsLocal =
    calculations.annualLaborSavingsLocal ?? calculations.annualLaborSavingsIDR ?? null
  const annualProcessSavingsLocal =
    calculations.annualProcessSavingsLocal ?? calculations.annualProcessSavingsIDR ?? null
  const costOfInaction90DaysLocal =
    calculations.costOfInaction90DaysLocal ?? calculations.costOfInaction90DaysIDR ?? null

  const highRiskCount = risks.filter(r => r.severity === 'HIGH').length
  const quickWinCount = opportunities.filter(o => o.quadrant === 'quick_win').length

  // Assessment broken into individual bullet lines matching the screenshot
  // The headline score is the deterministic composite only: identical answers
  // must always produce the identical score, and the history sparkline/delta
  // chip (stored composites) must end on the number shown here. It used to be
  // blended 70/30 with the LLM's own score, which made it non-reproducible.
  const displayScores = scores

  // Phase E1.1 — industry benchmark overlay (pure display, no score change).
  // null when qualitative.industry is missing/unrecognized — every consumer
  // below must degrade gracefully to the pre-Phase-E layout in that case.
  const industryBenchmark = getIndustryBenchmark(qualitative.industry)

  // Phase E1.3/E2.3 — history-derived delta chip + sparkline. Both are null/
  // empty (and therefore invisible) for signed-out users, users with fewer
  // than 2 saved assessments, or a flat composite score — see
  // lib/diagnosticHistory.ts for the exact gating.
  const historyDelta = computeDelta(history, locale)
  const historySeries = compositeSeries(history)
  const compositeVsMedian = industryBenchmark
    ? formatVsMedian(displayScores.composite, industryBenchmark.composite, locale)
    : null

  // Executive Operational Diagnosis — identical strings to the PDF (shared builders in
  // lib/readinessNarrative.ts), fed the same displayScores the PDF gets.
  const dimScoreOf = (k: string) => Math.round((scores as unknown as Record<string, number>)[k] ?? 0)
  const verdictNarrative = buildVerdictNarrative({
    company: context.company || 'Your organisation',
    composite: displayScores.composite,
    maturityLevel: displayScores.maturityLevel,
    weakestKey: scores.weakestDimension,
    weakestScore: dimScoreOf(scores.weakestDimension),
    strongestKey: scores.strongestDimension,
    strongestScore: dimScoreOf(scores.strongestDimension),
  }, locale)
  // Plain-language translation of the strongest/weakest dimension pair —
  // sits above the 6-dimension breakdown in Operational Health so a
  // non-finance reader gets "so what" before the raw numbers.
  const operationalHealthPlainLanguage = buildOperationalHealthPlainLanguage({
    strongestKey: scores.strongestDimension,
    strongestScore: dimScoreOf(scores.strongestDimension),
    strongestLabel: DIM_LABELS[locale][scores.strongestDimension] ?? scores.strongestDimension,
    weakestKey: scores.weakestDimension,
    weakestScore: dimScoreOf(scores.weakestDimension),
    weakestLabel: DIM_LABELS[locale][scores.weakestDimension] ?? scores.weakestDimension,
  }, locale)
  const firstMoves = buildFirstMoves({
    firstImprovement: Array.isArray(roomForImprovement) && roomForImprovement.length > 0
      ? roomForImprovement[0] : null,
    topOpportunity: opportunities[0] ?? null,
    hasBudgetInput: (calculations.assumedBudgetMidpointLocal ?? (calculations as any).assumedBudgetMidpointUSD) != null,
    leadershipClause: buildLeadershipClause(qualitative.leadershipAlignment || '', locale),
  }, locale)

  // Executive Summary (section 1) + Executive Insights (per-section closers)
  // + AI Enablement (section 10) — identical builders/strings to the PDF.
  const topOpportunityTitle = opportunities[0]?.title ?? null
  const businessValueLabel = totalAnnualSavingsLocal != null ? fmtLocal(totalAnnualSavingsLocal) : null
  const executiveSummary = buildExecutiveSummary({
    company: context.company || 'Your organisation',
    composite: displayScores.composite,
    maturityLevel: displayScores.maturityLevel,
    weakestKey: scores.weakestDimension,
    weakestScore: dimScoreOf(scores.weakestDimension),
    strongestKey: scores.strongestDimension,
    strongestScore: dimScoreOf(scores.strongestDimension),
    businessValueLabel,
    topOpportunityTitle,
  }, locale)
  // ID: flowing prose (an arrow chain of noun phrases reads as machine-
  // translated in Indonesian). EN: keep the existing chip-chain UI, which
  // reads fine as an English business-writing convention.
  const weakestConsequenceNarrative = buildConsequenceNarrative(scores.weakestDimension, locale)
  const weakestConsequenceChain = weakestConsequenceNarrative ? null : (DIM_CONSEQUENCE_CHAINS[locale][scores.weakestDimension] ?? null)
  const diagnosisInsight = buildExecutiveInsight('diagnosis', { weakestKey: scores.weakestDimension }, locale)
  const topOpportunity = opportunities[0] ?? null
  const opportunitiesInsight = buildExecutiveInsight('opportunities', {
    topOpportunityTitle: topOpportunity?.title ?? null,
    topOpportunityTimeToValueWeeks: topOpportunity?.timeToValueWeeks ?? null,
    topOpportunityDataReadiness: topOpportunity?.dataReadiness ?? null,
  }, locale)
  // Adaptive ROI window (see lib/roiHorizon.ts). Older stored reports have no
  // roiHorizonYears and were computed on the fixed 3-year window → 3.
  const roiYears = getRoiHorizonYears(calculations)
  const roiWindowNote = horizonNote(roiYears, (calculations as any).netBreakEvenYears, locale)
  // Prescriptive close of the Financial Case: the investment ceilings and
  // savings floors that turn each red figure green (see lib/investmentThresholds.ts).
  const investmentThresholds = getInvestmentThresholds(calculations as never)
  // Stated budget vs. investment ceiling (≤24-month payback), same window —
  // shown above the tiles so a negative case reads as "budget too large for
  // this scope", with the numbers that fix it, rather than as an error.
  // Required basis (new reports): investment = what the recommended scope
  // costs with Aivory; the budget is the ceiling it's compared against. The
  // budget-vs-ceiling table and the threshold table only apply to the older
  // whole-budget basis.
  const requiredBasis = isRequiredBasis(calculations as never)
  const rateSourceNote = (() => {
    const c = calculations as any
    if (c.hourlyRateSource !== 'benchmark' || c.assumedHourlyRateLocal == null) return null
    const rejected = c.hourlyCostRejected === true
    return locale === 'id'
      ? `Nilai tenaga kerja dihitung dengan ${fmtLocal(c.assumedHourlyRateLocal)} per jam, perkiraan dari benchmark pasar (${c.rateBenchmarkLabelId ?? 'industri'}), ${rejected ? 'karena biaya per jam yang Anda isi tampak di luar kewajaran (mis. gaji bulanan, bukan per jam)' : 'karena biaya per jam tidak diisi'}. Jalankan ulang diagnostic dengan biaya per jam Anda sendiri untuk kasus yang lebih akurat.`
      : `Labor is valued at ${fmtLocal(c.assumedHourlyRateLocal)} per hour, an estimate from a market benchmark (${c.rateBenchmarkLabel ?? 'industry'}), ${rejected ? 'because the hourly cost you entered looked out of range (e.g. a monthly salary rather than an hourly figure)' : 'because no hourly cost was entered'}. Re-run the diagnostic with your own hourly cost for a more accurate case.`
  })()
  const planCard = requiredBasis ? buildPlanComparison(calculations as any, (v) => fmtLocal(v), locale, { companySize: (qualitative as any)?.companySize || null, fte: context.quantitative?.fteCountInScope ?? null }) : null
  // Reports computed since 2026-11-06 have no running cost (the Aivory plan is a recommendation), so
  // Payback / ROI / NPV share one basis; stored older reports still show their running-cost tiles.
  const runCost = hasRunningCost(calculations as any)
  const headlineNet = (calculations as any).headlineBasis === 'net'
  const transformationModel = (calculations as any).requiredInvestment?.costModel === 'transformation'
  const pricedTag = pricedOnlyTag(unpricedCount(calculations as any), locale)
  const investmentBasisNote = (headlineNet
    ? (locale === 'id' ? 'Setelah biaya software yang direkomendasikan' : 'Net of the recommended software cost')
    : runCost
      ? (locale === 'id' ? 'Sebelum biaya berjalan · investasi = kebutuhan tahun pertama' : 'Before running costs · investment = year-1 requirement')
      : transformationModel
        ? (locale === 'id' ? 'Investasi = setup tim + software, tahun pertama' : 'Investment = your setup + software, year 1')
        : (locale === 'id' ? 'Investasi = paket + setup tahun pertama' : 'Investment = package + setup, year 1')) + pricedTag
  const increments = buildProcessIncrements(opportunities, calculations as any, context.quantitative)
  const teamHoursNote = describeTeamHours(context.quantitative, locale)
  const incrementsSummary = formatIncrementsSummary(increments, locale)
  const planDisplayName = (() => { const p = (calculations as any).requiredInvestment?.plan; return p ? p.charAt(0).toUpperCase() + p.slice(1) : '' })()
  const netVerdict = requiredBasis ? buildNetVerdict({ ...(calculations as any), planName: planDisplayName, headlineNet, costLabel: transformationModel ? { en: 'the recommended software', id: 'software yang direkomendasikan' } : null }, locale, fmtLocal) : null
  const requiredView = buildRequiredInvestmentView(calculations as never, (v) => fmtLocal(v), locale)
  const investmentComparison = requiredBasis ? null : buildInvestmentComparison(calculations as never, roiYears)
  // Capacity value — cost avoidance from expected growth, on its own line.
  const capacityView = buildCapacityValueView(calculations as never, (v) => fmtLocal(v), locale)
  const financialInsight = buildExecutiveInsight('financial', {
    hasBudgetInput: (calculations.assumedBudgetMidpointLocal ?? (calculations as any).assumedBudgetMidpointUSD) != null,
    paybackMonths: calculations.paybackMonths,
    threeYearROIPercent: calculations.threeYearROIPercent,
    roiHorizonYears: roiYears,
  }, locale)
  const topImprovement = Array.isArray(roomForImprovement) && roomForImprovement.length > 0
    ? roomForImprovement[0] : null
  const improvementsInsight = buildExecutiveInsight('improvements', {
    topImprovementTitle: topImprovement?.title ?? null,
    topImprovementAction: topImprovement?.recommendedAction ?? null,
  }, locale)
  const aiEnablement = buildAiEnablement({
    topOpportunityTitle,
    weakestLabel: DIM_LABELS[locale][scores.weakestDimension] ?? scores.weakestDimension,
  }, locale)

  // Phase E2.6 — section-level "so what" captions. Dimension bars' caption
  // lives inside DimensionBenchmarkBars itself (shared with the PDF via the
  // same builder); these four are page-only or need page-local data.
  const radarCaption = buildDimensionSpreadCaption(scores as unknown as Record<string, number>, locale)
  const opportunityMatrixCaption = buildOpportunityMatrixCaption(opportunities, locale)
  const roiTilesCaption = buildRoiTilesCaption(annualLaborSavingsLocal, annualProcessSavingsLocal, locale)
  const riskRegisterCaption = buildRiskRegisterCaption(risks, locale)

  const assessmentBullets: { icon: string; color: string; text: string }[] = locale === 'id' ? [
    { icon: '▲', color: 'var(--color-accent-report)', text: `Perusahaan/organisasi Anda memperoleh skor ${displayScores.composite}/100, berada pada kematangan ${maturityLevelLabel(displayScores.maturityLevel, locale)}.` },
    { icon: '▲', color: 'var(--color-accent-report)', text: `Dimensi terkuat: ${humanizeDimensionKey(scores.strongestDimension, locale)}.` },
    { icon: '▽', color: '#fbbf24', text: `Kesenjangan terbesar: ${humanizeDimensionKey(scores.weakestDimension, locale)}.` },
    { icon: '▽', color: '#fbbf24', text: `${highRiskCount} risiko tingkat tinggi teridentifikasi.` },
    { icon: '▶', color: 'var(--color-accent-report)', text: `${quickWinCount} peluang quick win tersedia.` },
  ] : [
    { icon: '▲', color: 'var(--color-accent-report)', text: `Your company / organisation scores ${displayScores.composite}/100, placing it at ${maturityLevelLabel(displayScores.maturityLevel, locale)} maturity.` },
    { icon: '▲', color: 'var(--color-accent-report)', text: `Strongest dimension: ${humanizeDimensionKey(scores.strongestDimension, locale)}.` },
    { icon: '▽', color: '#fbbf24', text: `Greatest gap: ${humanizeDimensionKey(scores.weakestDimension, locale)}.` },
    { icon: '▽', color: '#fbbf24', text: `${highRiskCount} high-severity risk${highRiskCount !== 1 ? 's' : ''} identified.` },
    { icon: '▶', color: 'var(--color-accent-report)', text: `${quickWinCount} quick-win opportunit${quickWinCount !== 1 ? 'ies' : 'y'} available.` },
  ]

  const sortedRisks = [...risks].sort((a, b) => {
    const order = { HIGH: 0, MEDIUM: 1, LOW: 2 }
    return order[a.severity] - order[b.severity]
  })

  // C5 — Operational Constraints is a standalone section ONLY with ≥2 risks.
  // A single risk is folded into the Executive Operational Diagnosis as one
  // "Key constraint: …" line (shared builder → identical to the PDF); 0 risks
  // render nothing. Keeps a lone risk from reading as an empty, templated
  // section.
  const hasStandaloneConstraints = risks.length >= 2
  const foldedConstraint = buildFoldedConstraintNote(risks, locale)

  // `questionId` lets qualVal translate a canonical stored answer (a radio/
  // multiselect option string from the intake flow) to its Bahasa Indonesia
  // display label via the same dictionary the intake flow itself uses.
  // Omit it for free-text answers (primaryObjective, topPainPoints,
  // kpiBaseline) — there is no canonical value to look up for those.
  function qualVal(v: string | string[] | undefined, questionId?: string): string {
    const fallback = locale === 'id' ? 'Belum diberikan' : 'Not provided'
    const translate = (s: string) => (locale === 'id' && questionId) ? humanizeAnswerId(questionId, s) : s
    if (!v) return fallback
    if (Array.isArray(v)) return v.length > 0 ? v.map(translate).join(', ') : fallback
    return v.trim() ? translate(v.trim()) : fallback
  }

  // Phase E2.5 — sticky section nav rail. Mirrors the section order below;
  // the "Improvement Priorities" entry is only included when that card
  // actually renders, so the rail never points at a missing anchor.
  const hasImprovementPriorities =
    Array.isArray(roomForImprovement) && roomForImprovement.length > 0
  const navSections = locale === 'id' ? [
    { id: 'section-executive-summary', label: 'Ringkasan Eksekutif' },
    { id: 'section-operational-health', label: 'Kesehatan Operasional' },
    { id: 'section-executive-diagnosis', label: 'Diagnosis' },
    { id: 'section-operations-analysis', label: 'Analisis Operasional' },
    ...(hasStandaloneConstraints ? [{ id: 'section-operational-constraints', label: 'Kendala' }] : []),
    { id: 'section-transformation-opportunities', label: 'Peluang' },
    { id: 'section-financial-case', label: 'Analisis Keuangan' },
    ...(hasImprovementPriorities ? [{ id: 'section-improvement-priorities', label: 'Prioritas' }] : []),
    { id: 'section-business-context', label: 'Konteks Bisnis' },
    { id: 'section-ai-enablement', label: 'Pemanfaatan AI' },
  ] : [
    { id: 'section-executive-summary', label: 'Executive Summary' },
    { id: 'section-operational-health', label: 'Operational Health' },
    { id: 'section-executive-diagnosis', label: 'Diagnosis' },
    { id: 'section-operations-analysis', label: 'Operations Analysis' },
    // C5 — only list Constraints when it actually renders as its own section
    // (≥2 risks); otherwise the rail would point at a merged-away anchor.
    ...(hasStandaloneConstraints ? [{ id: 'section-operational-constraints', label: 'Constraints' }] : []),
    { id: 'section-transformation-opportunities', label: 'Opportunities' },
    { id: 'section-financial-case', label: 'Financial Case' },
    ...(hasImprovementPriorities ? [{ id: 'section-improvement-priorities', label: 'Priorities' }] : []),
    { id: 'section-business-context', label: 'Business Context' },
    { id: 'section-ai-enablement', label: 'AI Enablement' },
  ]

  return (
    <div className={styles.page}>
      <div className={styles.reportRow}>
      <div className={styles.content} id="diagnostic-report">
        <div className={styles.languageSwitcherRow}>
          <label htmlFor="result-lang" className={styles.languageSwitcherLabel}>
            {locale === 'id' ? 'Bahasa' : 'Language'}
          </label>
          <select
            id="result-lang"
            className={styles.languageSwitcher}
            value={locale}
            onChange={(e) => setLocale(e.target.value as 'en' | 'id')}
          >
            <option value="en">English</option>
            <option value="id">Bahasa Indonesia</option>
          </select>
        </div>

        <HeaderBar
          company={context.company}
          submittedAt={context.submittedAt}
          onDownloadPdf={handleDownloadPdf}
          isExportingPdf={isExportingPdf}
          delta={historyDelta}
          locale={locale}
        />

        {/* ── Executive Summary ── */}
        <div id="section-executive-summary" className={`${styles.card} ${styles.executiveSummaryCard}`}>
          <h2 className={styles.sectionLabel}>{locale === 'id' ? 'Ringkasan Eksekutif' : 'Executive Summary'}</h2>
          <p className={styles.executiveSummaryText}>{executiveSummary}</p>

          {/* Glossary — defines the handful of English/finance terms this
              report keeps in their original form, once, up front, so they
              read without re-explaining every time they appear later. */}
          <div className={styles.glossaryBox}>
            <p className={styles.glossaryTitle}>{locale === 'id' ? 'Istilah dalam laporan ini' : 'Terms used in this report'}</p>
            <dl className={styles.glossaryList}>
              {GLOSSARY_TERMS[locale].map((g) => (
                <div key={g.term} className={styles.glossaryItem}>
                  <dt className={styles.glossaryTerm}>{g.term}</dt>
                  <dd className={styles.glossaryDefinition}>{g.definition}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>

        {/* ── Operational Health ── */}
        <div id="section-operational-health" className={styles.card}>
          <h2 className={styles.sectionLabel}>{locale === 'id' ? 'Kesehatan Operasional' : 'Operational Health'}</h2>
          <p className={styles.plainLanguageLead}>{operationalHealthPlainLanguage}</p>

          {/* Top row: ScoreRing | RadarChart */}
          <div className={styles.scorecardTopRow}>
            <div className={styles.scorecardRingCol}>
              <ScoreRing score={displayScores.composite} maturityLevel={maturityLevelLabel(displayScores.maturityLevel, locale)} locale={locale} />
              {compositeVsMedian && (
                <p className={styles.compositeBenchmarkCaption}>
                  {compositeVsMedian}
                  <br />
                  <span className={styles.compositeBenchmarkDisclaimer}>
                    {locale === 'id' ? 'Benchmark yang bersifat arah, bukan statistik terukur.' : 'Directional benchmark, not a measured statistic.'}
                  </span>
                </p>
              )}
              <HistorySparkline series={historySeries} locale={locale} />
            </div>
            <div className={styles.scorecardChartCol}>
              <div>
                <RadarChart scores={scores} benchmark={industryBenchmark} locale={locale} />
                <p className={styles.vizCaption}>{radarCaption}</p>
              </div>
            </div>
          </div>

          {/* Bottom row: Strongest/Weakest | Assessment bullets */}
          <div className={styles.scorecardBottomRow}>
            {/* Left: Strongest + Weakest with colored underline bars */}
            <div className={styles.summaryRow}>
              <div className={styles.summaryItem}>
                <span className={styles.summaryLabel}>{locale === 'id' ? 'Terkuat' : 'Strongest'}</span>
                <span className={styles.summaryValue}>{humanizeDimensionKey(scores.strongestDimension, locale)}</span>
                <span className={styles.summaryBar} style={{ background: 'var(--color-accent-report)' }} />
              </div>
              <div className={styles.summaryItem}>
                <span className={styles.summaryLabel}>{locale === 'id' ? 'Terlemah' : 'Weakest'}</span>
                <span className={styles.summaryValue}>{humanizeDimensionKey(scores.weakestDimension, locale)}</span>
                <span className={styles.summaryBar} style={{ background: '#fbbf24' }} />
              </div>
            </div>

            {/* Right: bullet list with colored triangle icons */}
            <ul className={styles.assessmentList}>
              {assessmentBullets.map((b, i) => (
                <li key={i} className={styles.assessmentItem}>
                  <span className={styles.assessmentIcon} style={{ color: b.color }}>{b.icon}</span>
                  <span className={styles.assessmentText}>{b.text}</span>
                </li>
              ))}
            </ul>
          </div>

          <DimensionBenchmarkBars scores={scores} benchmark={industryBenchmark} locale={locale} />
          <DimensionDrivers scoreDrivers={scoreDriversLocalized} locale={locale} />
        </div>

        {/* ── Executive Operational Diagnosis — same narrative the PDF renders ── */}
        <div id="section-executive-diagnosis" className={styles.card}>
          <h2 className={styles.sectionLabel}>{locale === 'id' ? 'Diagnosis Operasional Eksekutif' : 'Executive Operational Diagnosis'}</h2>
          <p className={styles.verdictNarrative}>{verdictNarrative}</p>
          {weakestConsequenceNarrative && (
            <p className={styles.consequenceNarrative}>{weakestConsequenceNarrative}</p>
          )}
          {weakestConsequenceChain && (
            <div className={styles.consequenceChain}>
              {weakestConsequenceChain.map((step, i) => (
                <span key={i} style={{ display: 'contents' }}>
                  {i > 0 && <span className={styles.consequenceChainArrow}>→</span>}
                  <span className={styles.consequenceChainStep}>{step}</span>
                </span>
              ))}
            </div>
          )}
          <div className={styles.verdictMoves}>
            {firstMoves.map((move, i) => (
              <div key={i} className={styles.verdictMoveRow}>
                <span className={styles.verdictMoveNum}>{String(i + 1).padStart(2, '0')}</span>
                <div className={styles.verdictMoveBody}>
                  <span className={styles.verdictMoveTitle}>{move.title}</span>
                  <p className={styles.verdictMoveText}>{move.body}</p>
                </div>
              </div>
            ))}
          </div>
          {/* C5 — single folded constraint (only when exactly 1 risk). */}
          {foldedConstraint && (
            <p className={styles.foldedConstraint}>{foldedConstraint}</p>
          )}
          <div className={styles.executiveInsight}>
            <span className={styles.executiveInsightLabel}>{locale === 'id' ? 'Wawasan Eksekutif' : 'Executive Insight'}</span>
            {diagnosisInsight}
          </div>
        </div>

        {/* ── Business Operations Analysis (model-generated; numbers stay deterministic) ── */}
        <div id="section-operations-analysis" className={styles.card}>
          <h2 className={styles.sectionLabel}>{locale === 'id' ? 'Analisis Operasional Bisnis' : 'Business Operations Analysis'}</h2>
          {locale === 'id' && llmView && !llmView.isTranslatedId && (
            <p className={styles.aiLanguageNote}>
              Analisis naratif di bawah ini masih dalam Bahasa Inggris karena laporan ini dibuat sebelum dukungan Bahasa Indonesia untuk bagian ini tersedia.
            </p>
          )}
          {llmView ? (
            <>
              {(llmView.narrative_summary || llmView.narrative) && (
                <p className={styles.aiNarrative}>
                  {llmView.narrative_summary || llmView.narrative}
                </p>
              )}
              <div className={styles.aiGrid}>
                {Array.isArray(llmView.strengths) && llmView.strengths.length > 0 && (
                  <div>
                    <h3 className={styles.aiColLabel}>{locale === 'id' ? 'Kekuatan' : 'Strengths'}</h3>
                    <ul className={styles.aiList}>
                      {llmView.strengths.slice(0, 5).map((s: string, i: number) => (
                        <li key={i}>{s}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {(() => {
                  const constraints = llmView.primary_constraints ?? llmView.blockers
                  return Array.isArray(constraints) && constraints.length > 0 ? (
                    <div>
                      <h3 className={styles.aiColLabel}>{locale === 'id' ? 'Kendala utama' : 'Primary constraints'}</h3>
                      <ul className={styles.aiList}>
                        {constraints.slice(0, 5).map((s: string, i: number) => (
                          <li key={i}>{s}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null
                })()}
                {(() => {
                  const opps = llmView.automation_opportunities ?? llmView.opportunities
                  return Array.isArray(opps) && opps.length > 0 ? (
                    <div>
                      <h3 className={styles.aiColLabel}>{locale === 'id' ? 'Peluang transformasi' : 'Transformation opportunities'}</h3>
                      <ul className={styles.aiList}>
                        {opps.slice(0, 5).map((s: string, i: number) => (
                          <li key={i}>{s}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null
                })()}
              </div>
              {webView && (
                <div className={styles.webInsights} data-state={webView.state}>
                  <h3 className={styles.aiColLabel}>{webView.source === 'document' ? (locale === 'id' ? 'Dokumen Anda' : 'Your document') : (locale === 'id' ? 'Website Anda' : 'Your website')}</h3>
                  {webView.facts.length > 0 && (
                    <dl className={styles.webFacts}>
                      {webView.facts.map(f => (
                        <div key={f.label} className={styles.webFact}>
                          <dt>{f.label}</dt>
                          <dd>{f.value}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                  {webView.insights.length > 0 && (
                    <ul className={styles.aiList}>
                      {webView.insights.map((s, i) => (
                        <li key={i}>
                          {splitBold(s).map((seg, j) => (seg.bold ? <strong key={j}>{seg.text}</strong> : <span key={j}>{seg.text}</span>))}
                        </li>
                      ))}
                    </ul>
                  )}
                  {webView.note && <p className={styles.webNote}>{webView.note}</p>}
                </div>
              )}
              {llmView.recommended_next_step && (
                <p className={styles.aiNextStep}>
                  <strong>{locale === 'id' ? 'Langkah berikutnya yang disarankan:' : 'Recommended next step:'}</strong> {llmView.recommended_next_step}
                </p>
              )}
            </>
          ) : (
            <p className={styles.aiUnavailable}>
              {locale === 'id'
                ? 'Analisis operasional bisnis tidak tersedia untuk pengajuan ini. Skor dan proyeksi dalam laporan ini dihitung langsung dari jawaban Anda.'
                : 'Business operations analysis was unavailable for this submission. The scores and projections in this report are calculated directly from your answers.'}
            </p>
          )}
        </div>

        <AnswerChecks items={context.contradictions} locale={locale === 'id' ? 'id' : 'en'} variant="report" />

        <FigureOrigins
          items={context.figureOrigins}
          locale={locale === 'id' ? 'id' : 'en'}
          profileSource={webView && webView.state !== 'unavailable' && webView.state !== 'social_only' ? webView.source : null}
        />
        <DataQuality quality={context.dataQuality} locale={locale === 'id' ? 'id' : 'en'} />
        <EvidenceGaps items={context.evidenceGaps} locale={locale === 'id' ? 'id' : 'en'} />

        {planCard && (
          <div id="section-aivory-plan" className={styles.card}>
            <h2 className={styles.sectionLabel}>{planCard.heading}</h2>
            <p className={styles.planWhat}><strong>{planCard.recommendation}</strong></p>
            <p className={styles.planWhat}>{planCard.optionLine}</p>
            {planCard.valueLine && <p className={styles.planWhat}>{planCard.valueLine}</p>}
            <p className={styles.planWhat}>{planCard.whatItIs}</p>
            <div className={styles.planGrid}>
              {planCard.rows.map((row) => (
                <div key={row.plan} className={`${styles.planOption} ${row.recommended ? styles.planOptionUsed : ''}`}>
                  <div className={styles.planOptionHead}>
                    <strong>{row.name}</strong>
                    {row.recommended && <span className={styles.planBadge}>{planCard.labels.recommended}</span>}
                  </div>
                  <dl className={styles.planFacts}>
                    <div><dt>{planCard.labels.who}</dt><dd>{row.who}</dd></div>
                    <div><dt>{planCard.labels.includes}</dt><dd>{row.includes}</dd></div>
                    <div><dt>{planCard.labels.price}</dt><dd>{row.price}</dd></div>
                    <div><dt>{planCard.labels.yearly}</dt><dd>{row.yearly}</dd></div>
                    <div><dt>{planCard.labels.share}</dt><dd style={{ fontWeight: 700 }}>{row.share}</dd></div>
                  </dl>
                </div>
              ))}
            </div>
            <p className={styles.planCaveat}>{planCard.caveat}</p>
          </div>
        )}

        {/* ── Operational Constraints (was Risk Register) — C5: standalone
              only with ≥2 risks; a single risk is folded into the diagnosis
              above, 0 risks render nothing. ── */}
        {hasStandaloneConstraints && (
          <div id="section-operational-constraints" className={styles.card}>
            <h2 className={styles.sectionLabel}>{locale === 'id' ? 'Kendala Operasional' : 'Operational Constraints'}</h2>
            {riskRegisterCaption && <p className={styles.vizCaption}>{riskRegisterCaption}</p>}
            <div className={styles.riskList}>
              {sortedRisks.map(risk => (
                <RiskCard key={risk.id} risk={risk} locale={locale} />
              ))}
            </div>
          </div>
        )}

        {/* ── Transformation Opportunities ── */}
        <div id="section-transformation-opportunities" className={styles.card}>
          <h2 className={styles.sectionLabel}>{locale === 'id' ? 'Peluang Transformasi' : 'Transformation Opportunities'}</h2>
          {incrementsSummary && opportunities.length > 0 && <p className={styles.vizCaption}>{incrementsSummary}</p>}
          {opportunities.length === 0 ? (
            <p className={styles.emptyMessage}>{locale === 'id' ? 'Belum ada peluang yang teridentifikasi.' : 'No opportunities identified.'}</p>
          ) : (
            <div className={styles.matrixLayout}>
              <div className={styles.matrixCol}>
                <OpportunityMatrix
                  opportunities={opportunities}
                  highlightedId={highlightedId}
                  onDotClick={(id) => setHighlightedId(prev => prev === id ? null : id)}
                  locale={locale}
                />
                {opportunityMatrixCaption && <p className={styles.vizCaption}>{opportunityMatrixCaption}</p>}
              </div>
              <div className={styles.opportunityList}>
                {opportunities.map((opp, idx) => (
                  <OpportunityCard
                    key={opp.id}
                    opportunity={opp}
                    isHighlighted={opp.id === highlightedId}
                    colorIndex={idx}
                    currencyCode={currencyCode}
                    locale={locale}
                    increment={increments.byId[opp.id] ?? null}
                  />
                ))}
              </div>
            </div>
          )}
          <div className={styles.executiveInsight}>
            <span className={styles.executiveInsightLabel}>{locale === 'id' ? 'Wawasan Eksekutif' : 'Executive Insight'}</span>
            {opportunitiesInsight}
          </div>

          {/* ── Recommended Training Program — PDF parity ──
              The PDF has carried this section since the tracks were built
              (pdfExport "Program Pelatihan yang Direkomendasikan") but the
              dashboard never rendered it. Same data, same source of truth:
              opportunities[].trainingTracks from the engine. */}
          {(() => {
            const trainingOpp = opportunities.find((o) => Array.isArray(o.trainingTracks) && o.trainingTracks.length > 0)
            if (!trainingOpp) return null
            return (
              <div className={styles.executiveInsight}>
                <span className={styles.executiveInsightLabel}>{locale === 'id' ? 'Program Pelatihan yang Direkomendasikan' : 'Recommended Training Program'}</span>
                <p style={{ margin: '0 0 12px', opacity: 0.8, fontSize: '0.9rem' }}>
                  {locale === 'id'
                    ? `${trainingOpp.title} di atas terurai menjadi jalur pelatihan berikut.`
                    : `${trainingOpp.title} above breaks down into the following tracks.`}
                </p>
                <div style={{ display: 'grid', gap: 12 }}>
                  {trainingOpp.trainingTracks!.map((track, i) => (
                    <div key={i} style={{ border: '1px solid rgba(255,255,255,0.08)', borderRadius: 10, padding: '12px 16px' }}>
                      <div style={{ fontWeight: 700, fontSize: '0.95rem' }}>
                        {locale === 'id'
                          ? `${track.headline} untuk ${track.audience}`
                          : `${track.headline} for ${track.audience}`}
                      </div>
                      <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: '0.88rem', opacity: 0.85 }}>
                        {track.topics.map((t, j) => <li key={j}>{t}</li>)}
                      </ul>
                      {Array.isArray(track.tools) && track.tools.length > 0 && (
                        <div style={{ marginTop: 8, fontSize: '0.82rem', opacity: 0.7 }}>
                          {locale === 'id' ? 'Tool: ' : 'Tools: '}{track.tools.join(', ')}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )
          })()}

          {/* ── Recommended SDK & Software — catalog-backed ──
              Deterministic keyword match over the user's own pain points,
              opportunity titles, and industry (lib/softwareCatalog.ts) —
              never LLM-invented. Region-aware (ID vendors for IDR users),
              entry pricing shown in the report currency. */}
          {(() => {
            const picks = selectSoftwareForContext(context as never, opportunities.map((o) => o.title), currencyCode)
            if (picks.length === 0) return null
            const rate = getRate(currencyCode)
            return (
              <div className={styles.executiveInsight}>
                <span className={styles.executiveInsightLabel}>{locale === 'id' ? 'Rekomendasi SDK & Software' : 'Recommended SDK & Software'}</span>
                <p style={{ margin: '0 0 12px', opacity: 0.8, fontSize: '0.9rem' }}>
                  {locale === 'id'
                    ? 'Dicocokkan dengan jawaban diagnostik Anda — dipilih agar transformasi bisa dimulai dari implementasi yang paling simpel dulu, baru ditingkatkan sesuai kebutuhan.'
                    : 'Matched to your diagnostic answers — chosen so your transformation can start with the simplest possible implementation first, then scale as needed.'}
                </p>
                <div style={{ display: 'grid', gap: 10 }}>
                  {picks.map((pick) => (
                    <div key={pick.name} style={{ border: '1px solid rgba(255,255,255,0.08)', borderRadius: 10, padding: '12px 16px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                        <div style={{ fontWeight: 700, fontSize: '0.95rem' }}>{pick.name}</div>
                        <div style={{ fontSize: '0.82rem', opacity: 0.75 }}>{formatPick(pick, currencyCode, rate, locale)}<span title={locale === 'id' ? 'Harga entry-tier publik, dapat berubah' : 'Public entry-tier price, subject to change'}> *</span></div>
                      </div>
                      <div style={{ fontSize: '0.8rem', opacity: 0.6, marginTop: 2, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        <span>{locale === 'id' ? pick.category.id : pick.category.en}</span>
                        {pick.aivoryIntegration && (
                          <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#86efac', border: '1px solid rgba(134,239,172,0.4)', borderRadius: 999, padding: '1px 8px', opacity: 1 }}>
                            ✓ {aivoryIntegrationLabel(locale)}
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: '0.88rem', opacity: 0.85, marginTop: 6 }}>
                        {locale === 'id' ? pick.reason.id : pick.reason.en}
                      </div>
                      <a
                        href={pick.vendorUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ fontSize: '0.82rem', opacity: 0.7, display: 'inline-block', marginTop: 6 }}
                      >
                        {pick.vendorUrl.replace('https://', '')} ↗
                      </a>
                    </div>
                  ))}
                </div>
                <p style={{ margin: '10px 0 0', opacity: 0.8, fontSize: '0.88rem', fontWeight: 600 }}>
                  {locale === 'id'
                    ? '* Harga entry-tier publik dan belum termasuk biaya implementasi. Satuannya tertera pada tiap harga: /pengguna/bln dihitung per satu pengguna (kalikan jumlah pengguna Anda), /karyawan/bln per satu karyawan, /outlet/bln per outlet, dan (paket tim) sudah mencakup satu tim; payment gateway dan API dikenakan biaya per transaksi atau per pemakaian. Harga dapat berubah sewaktu-waktu — selalu verifikasi ke vendor resmi sebelum membeli.'
                    : '* Public entry-tier prices, implementation cost not included. The unit is stated on each price: /user/mo is per single user (multiply by your user count), /employee/mo is per employee, /outlet/mo per outlet, and (team plan) already covers a team; payment gateways and APIs charge per transaction or per use. Prices change at any time — always verify with the official vendor before purchasing.'}
                </p>
              </div>
            )
          })()}
        </div>

        {/* ── Financial Case ── */}
        <div id="section-financial-case" className={styles.card}>
          <h2 className={styles.sectionLabel}>{locale === 'id' ? 'Analisis Keuangan' : 'Financial Case'}</h2>
          {context.teamSizeNeeded ? (
            <TeamSizeNeeded data={context.teamSizeNeeded} locale={locale === 'id' ? 'id' : 'en'} format={fmtLocal} />
          ) : (<>
          {/* Every tile below is a forward projection of the state AFTER the
              recommended improvements are in place, set against the stated
              budget — not a reading of today's numbers. Without this line
              readers took negative tiles for current losses. */}
          <p className={styles.financialTermsNote}>
            {locale === 'id'
              ? `Semua angka di bawah adalah proyeksi setelah perbaikan diterapkan — penghematan yang diperkirakan dari otomasi yang direkomendasikan, dibandingkan dengan ${requiredBasis ? 'investasi yang dibutuhkan' : 'anggaran yang Anda masukkan'}. Angka negatif berarti biaya investasi dan biaya berjalan lebih besar dari penghematan yang diproyeksikan, bukan kerugian yang terjadi saat ini.`
              : `Every figure below is a projection of the state after the improvements are in place — the savings expected from the recommended automation, set against ${requiredBasis ? 'the investment required' : 'the budget you entered'}. A negative figure means the investment and running cost exceed the projected savings, not a loss you are making today.`}
          </p>

          {qualitative.budgetCurrencyMismatch && ((calculations as any).statedBudgetLocal ?? calculations.assumedBudgetMidpointLocal) != null && (
            <div className={styles.confidenceBanner}>
              <p className={styles.confidenceHeadline}>
                {locale === 'id' ? 'Anggaran diisi dalam dolar AS' : 'Budget was entered in US dollars'}
              </p>
              <p className={styles.confidenceBody}>
                {locale === 'id'
                  ? `Kisaran anggaran Anda (${qualitative.budgetCurrencyMismatch}) dalam dolar AS, sedangkan laporan ini dalam ${context.currency}, sehingga anggaran Anda dihitung sebagai ≈ ${fmtLocal((calculations as any).statedBudgetLocal ?? calculations.assumedBudgetMidpointLocal)}. Jika anggaran sebenarnya dalam ${context.currency}, jalankan ulang diagnostik dan pilih kisaran anggaran dalam ${context.currency}.`
                  : `Your budget range (${qualitative.budgetCurrencyMismatch}) is in US dollars while this report is in ${context.currency}, so your budget is read as ≈ ${fmtLocal((calculations as any).statedBudgetLocal ?? calculations.assumedBudgetMidpointLocal)}. If your real budget is in ${context.currency}, re-run the diagnostic and pick a budget range in ${context.currency}.`}
              </p>
            </div>
          )}

          {calculations.noAutomationGap && (
            <div className={styles.confidenceBanner}>
              <p className={styles.confidenceHeadline}>
                {locale === 'id' ? 'Tidak ada kesenjangan otomasi yang tersisa' : 'No automation gap left to close'}
              </p>
              <p className={styles.confidenceBody}>
                {locale === 'id'
                  ? 'Target otomasi yang Anda tetapkan sudah sama dengan atau di bawah tingkat otomasi saat ini, sehingga tidak ada penghematan tambahan yang diproyeksikan. Naikkan target otomasi untuk memodelkan peluang berikutnya.'
                  : 'Your stated automation target is at or below your current automation level, so no additional savings are projected. Raise the target to model the next opportunity.'}
              </p>
            </div>
          )}

          {!calculations.hasEnoughDataForProjection && !calculations.noAutomationGap && (
            <div className={styles.confidenceBanner}>
              <p className={styles.confidenceHeadline}>
                {locale === 'id'
                  ? `Proyeksi dengan keyakinan ${calculations.confidenceLevel === 'low' ? 'rendah' : calculations.confidenceLevel === 'medium' ? 'sedang' : 'tinggi'}`
                  : `${calculations.confidenceLevel} confidence projection`}
              </p>
              <p className={styles.confidenceBody}>
                {locale === 'id'
                  ? 'Proyeksi ini didasarkan pada data input yang terbatas dan mungkin tidak mencerminkan hasil sebenarnya.'
                  : 'These projections are based on limited input data and may not reflect actual outcomes.'}
              </p>
              {/* Phase 2.3 — Confidence display: a "known vs not provided"
                  reasoning line built from calculations.missingInputs. A
                  separate raw "Missing inputs: manual hours/week, budget,
                  FTE count" line used to render right above this — always in
                  English regardless of locale (the field keys were never
                  translated) and redundant with what this line already says
                  in the "Belum diberikan: ..." clause. Removed rather than
                  translated: two disclosures of the same fact read as
                  noise, not extra information. */}
              {confidenceReasons.length > 0 && (
                <p className={styles.missingInputs}>
                  {confidenceReasons.join(' · ')}
                </p>
              )}
            </div>
          )}

          {requiredView && (
            <div className={styles.thresholdBlock} style={{ marginBottom: '1.25rem' }}>
              <span className={styles.thresholdLabel} style={{ color: '#86efac' }}>
                {locale === 'id' ? 'Anggaran Anda vs investasi yang dibutuhkan' : 'Your budget vs the investment required'}
              </span>
              <p className={styles.thresholdIntro}>{requiredView.explanation}</p>
              <div className={styles.thresholdTable} style={{ gridTemplateColumns: '1fr auto' }}>
                {requiredView.rows.map((r) => (
                  <Fragment key={r.label}>
                    <span className={styles.thresholdCell} style={r.emphasis ? { fontWeight: 700 } : undefined}>{r.label}</span>
                    <span
                      className={`${styles.thresholdCell} ${styles.thresholdCellNum}`}
                      style={{ fontWeight: r.emphasis ? 700 : undefined, color: r.tone === 'good' ? '#86efac' : r.tone === 'bad' ? '#f87171' : undefined }}
                    >
                      {r.value}
                    </span>
                  </Fragment>
                ))}
              </div>
              {requiredView.unpricedNote && <p className={styles.thresholdIntro} style={{ marginTop: '0.9rem' }}>{requiredView.unpricedNote}</p>}
              <p className={styles.thresholdFootnote}>{requiredView.footnote}</p>
            </div>
          )}

          {investmentComparison && (() => {
            const c = investmentComparison
            const H = c.horizonYears
            const tone = (v: number | null) => v == null ? undefined : { color: v < 0 ? '#f87171' : '#86efac' }
            const pct = (v: number) => formatRoi(v, locale, (n) => formatPercent(n, locale))
            const netPb = (v: number | null) => v == null
              ? (locale === 'id' ? `Tidak tercapai dalam ${H} tahun` : `Not reached in ${H} yrs`)
              : formatPaybackCapped(v, locale, H * 12)
            const rows: { label: string; a: string; b: string; ta?: React.CSSProperties; tb?: React.CSSProperties }[] = [
              { label: locale === 'id' ? 'Investasi' : 'Investment', a: fmtLocal(c.stated.investmentLocal), b: fmtLocal(c.ceiling.investmentLocal) },
              { label: locale === 'id' ? 'Biaya berjalan / tahun' : 'Running cost / yr', a: fmtLocal(c.stated.annualOngoingCostLocal), b: fmtLocal(c.ceiling.annualOngoingCostLocal) },
              { label: locale === 'id' ? 'Penghematan bersih / tahun' : 'Net savings / yr', a: fmtLocal(c.stated.netAnnualSavingsLocal), b: fmtLocal(c.ceiling.netAnnualSavingsLocal), ta: tone(c.stated.netAnnualSavingsLocal), tb: tone(c.ceiling.netAnnualSavingsLocal) },
              { label: locale === 'id' ? 'Payback' : 'Payback', a: formatPaybackCapped(c.stated.paybackMonths, locale, H * 12), b: formatPaybackCapped(c.ceiling.paybackMonths, locale, H * 12) },
              { label: locale === 'id' ? 'Payback bersih' : 'Net payback', a: netPb(c.stated.netPaybackMonths), b: netPb(c.ceiling.netPaybackMonths) },
              { label: roiLabel(H, locale), a: pct(c.stated.roiPercent), b: pct(c.ceiling.roiPercent), ta: tone(c.stated.roiPercent), tb: tone(c.ceiling.roiPercent) },
              { label: npvLabel(H, locale), a: fmtLocal(c.stated.npvLocal), b: fmtLocal(c.ceiling.npvLocal), ta: tone(c.stated.npvLocal), tb: tone(c.ceiling.npvLocal) },
            ]
            return (
              <div className={styles.thresholdBlock} style={{ marginBottom: '1.25rem' }}>
                <span className={styles.thresholdLabel} style={{ color: '#fbbf24' }}>
                  {locale === 'id' ? 'Kenapa ada angka negatif? — Anggaran Anda vs batas investasi' : 'Why are some figures negative? — Your budget vs the investment ceiling'}
                </span>
                <p className={styles.thresholdIntro}>{investmentComparisonExplanation(c, fmtLocal, locale)}</p>
                <div className={styles.thresholdTable}>
                  <span className={styles.thresholdHead}>{locale === 'id' ? `Dinilai selama ${H} tahun` : `Over ${H} years`}</span>
                  <span className={`${styles.thresholdHead} ${styles.thresholdHeadNum}`}>{locale === 'id' ? 'Anggaran Anda' : 'Your budget'}</span>
                  <span className={`${styles.thresholdHead} ${styles.thresholdHeadNum}`} style={{ color: '#86efac' }}>
                    {locale === 'id' ? `Batas investasi (payback ≤ ${CEILING_PAYBACK_MONTHS} bln)` : `Investment ceiling (≤ ${CEILING_PAYBACK_MONTHS}-mo payback)`}
                  </span>
                  {rows.map((r) => (
                    <Fragment key={r.label}>
                      <span className={styles.thresholdCell}>{r.label}</span>
                      <span className={`${styles.thresholdCell} ${styles.thresholdCellNum}`} style={r.ta}>{r.a}</span>
                      <span className={`${styles.thresholdCell} ${styles.thresholdCellNum}`} style={r.tb}>{r.b}</span>
                    </Fragment>
                  ))}
                </div>
                <p className={styles.thresholdFootnote}>
                  {locale === 'id'
                    ? `Cara membacanya: selama pengeluaran tahap pertama tidak melebihi ${fmtLocal(c.ceiling.investmentLocal)}, investasinya balik modal ≤ ${CEILING_PAYBACK_MONTHS} bulan dari penghematan yang sudah terukur. Menghabiskan seluruh anggaran hanya masuk akal kalau cakupan otomasinya diperluas sehingga penghematan tahunan ikut naik. Kotak-kotak di bawah menghitung seluruh anggaran yang Anda masukkan.`
                    : `How to read this: as long as first-phase spend stays at or below ${fmtLocal(c.ceiling.investmentLocal)}, it pays back within ${CEILING_PAYBACK_MONTHS} months from savings already measured. Spending the full budget only makes sense if the automation scope widens so annual savings rise with it. The tiles below are calculated on the full budget you entered.`}
                </p>
              </div>
            )
          })()}

          {rateSourceNote && <p className={styles.financialTermsNote}>{rateSourceNote}</p>}
          {netVerdict && <p className={styles.netVerdict}>{netVerdict}</p>}

          <div className={styles.roiGrid}>
            <ROIMetricTile label={locale === 'id' ? 'Value Bisnis yang Dihasilkan' : 'Business Value Created'} value={totalAnnualSavingsLocal} formatter={fmtLocal} variant="hero" confidenceLevel={calculations.confidenceLevel} locale={locale} />
            <ROIMetricTile label={locale === 'id' ? 'Value Tenaga Kerja yang Dipulihkan' : 'Recovered Labor Value'} value={annualLaborSavingsLocal} formatter={fmtLocal} confidenceLevel={calculations.confidenceLevel} locale={locale} />
            <ROIMetricTile label={locale === 'id' ? 'Value Efisiensi Proses' : 'Process Efficiency Value'} value={annualProcessSavingsLocal} formatter={fmtLocal} confidenceLevel={calculations.confidenceLevel} locale={locale} />
            <ROIMetricTile
              label={locale === 'id' ? 'Kapasitas Tim yang Dipulihkan' : 'Recovered Team Capacity'}
              subtitle={teamHoursNote ?? undefined}
              value={calculations.hoursReclaimedPerYear}
              formatter={(v) => locale === 'id' ? `${Math.round(v).toLocaleString('id-ID')} jam` : `${Math.round(v).toLocaleString('en-US')} hours`}
              confidenceLevel={calculations.confidenceLevel}
              locale={locale}
            />
            <ROIMetricTile label={locale === 'id' ? 'Periode Payback' : 'Payback Period'} value={calculations.paybackMonths} formatter={(v) => formatPaybackCapped(v, locale, headlineNet ? roiYears * 12 : undefined)} nullText={headlineNet ? (netPaybackNotReachedLabel(calculations as any, locale, roiYears) ?? undefined) : undefined} subtitle={requiredBasis ? investmentBasisNote : (locale === 'id' ? 'Dengan investasi = anggaran yang Anda masukkan' : 'Assumes investment = your full stated budget')} confidenceLevel={calculations.confidenceLevel} locale={locale} />
            <ROIMetricTile label={npvLabel(roiYears, locale)} value={(calculations as any).npv3YearLocal ?? null} formatter={fmtLocal} subtitle={locale === 'id' ? 'Value kini bersih @ diskonto 10%' : 'Net present value @ 10% discount'} confidenceLevel={calculations.confidenceLevel} locale={locale} />
            <ROIMetricTile
              label={roiLabel(roiYears, locale)}
              value={calculations.threeYearROIPercent}
              formatter={(v) => formatRoi(v, locale, (n) => formatPercent(n, locale))}
              subtitle={requiredBasis ? investmentBasisNote : (locale === 'id' ? 'Dengan investasi = anggaran yang Anda masukkan' : 'Assumes investment = your full stated budget')}
              confidenceLevel={calculations.confidenceLevel}
              locale={locale}
            />
            {runCost && (
              <>
            <ROIMetricTile label={locale === 'id' ? 'Biaya Berjalan Tahunan' : 'Annual Ongoing Cost'} value={(calculations as any).annualOngoingCostLocal ?? null} formatter={fmtLocal} subtitle={requiredBasis ? (transformationModel ? (locale === 'id' ? 'Software yang direkomendasikan, mulai tahun ke-2' : 'Recommended software, from year 2') : (locale === 'id' ? `Plan Aivory ${planDisplayName}, mulai tahun ke-2` : `Aivory ${planDisplayName} plan, from year 2`)) : (locale === 'id' ? 'Estimasi lisensi, pemeliharaan & dukungan' : 'Est. licenses, maintenance & support')} confidenceLevel={calculations.confidenceLevel} locale={locale} />
            <ROIMetricTile label={locale === 'id' ? 'Penghematan Bersih Tahunan' : 'Net Annual Savings'} value={(calculations as any).netAnnualSavingsLocal ?? null} formatter={fmtLocal} subtitle={locale === 'id' ? 'Setelah biaya berjalan' : 'After ongoing cost'} confidenceLevel={calculations.confidenceLevel} locale={locale} />
            {!headlineNet && (
            <ROIMetricTile label={locale === 'id' ? 'Periode Payback Bersih' : 'Net Payback Period'} value={(calculations as any).netPaybackMonths ?? null} formatter={(v) => formatPaybackCapped(v, locale, roiYears * 12)} subtitle={locale === 'id' ? 'Berdasarkan penghematan bersih' : 'On net savings'} confidenceLevel={calculations.confidenceLevel} locale={locale} nullText={netPaybackNotReachedLabel(calculations as any, locale, roiYears) ?? undefined} />
            )}
              </>
            )}
            {totalAnnualSavingsLocal != null && totalAnnualSavingsLocal > 0 && (
              <ROIMetricTile
                label={locale === 'id' ? 'Batas Investasi Impas' : 'Break-even Investment'}
                value={totalAnnualSavingsLocal * 2}
                formatter={fmtLocal}
                subtitle={locale === 'id' ? `Investasi maksimal agar payback ≤ 24 bulan — di atas angka ini, kasus bisnis ${roiYears} tahun menjadi lebih tipis` : `Max investment for a ≤ 24-month payback — above this, the ${roiYears}-year case thins out`}
                confidenceLevel={calculations.confidenceLevel}
                locale={locale}
              />
            )}
            <ROIMetricTile
              label={locale === 'id' ? 'Biaya Keterlambatan Operasional (90 hari)' : 'Operational Cost of Delay (90 days)'}
              value={costOfInaction90DaysLocal}
              formatter={fmtLocal}
              subtitle={
                locale === 'id'
                  ? 'Penghematan yang hilang jika ditunda 90 hari'
                  : 'Savings forgone if delayed by 90 days'
              }
              confidenceLevel={calculations.confidenceLevel}
              locale={locale}
            />
          </div>
          {roiTilesCaption && <p className={styles.vizCaption}>{roiTilesCaption}</p>}

          {capacityView && (
            <div className={styles.thresholdBlock} style={{ marginTop: '1.25rem' }}>
              <span className={styles.thresholdLabel} style={{ color: '#93c5fd' }}>{capacityView.title}</span>
              <p className={styles.thresholdIntro}>{capacityView.explanation}</p>
              <div className={styles.thresholdTable} style={{ gridTemplateColumns: '1fr auto' }}>
                {capacityView.rows.map((r) => (
                  <Fragment key={r.label}>
                    <span className={styles.thresholdCell} style={r.emphasis ? { fontWeight: 700 } : undefined}>{r.label}</span>
                    <span className={`${styles.thresholdCell} ${styles.thresholdCellNum}`} style={r.emphasis ? { fontWeight: 700, color: '#93c5fd' } : undefined}>{r.value}</span>
                  </Fragment>
                ))}
              </div>
              <p className={styles.thresholdFootnote}>{capacityView.footnote}</p>
            </div>
          )}

          {/* Bridges "ROI 3 Tahun" above (gross) and "Kisaran ROI 3 Tahun"
              below (net, after ongoing cost) — the two most-flagged-as-
              confusing numbers on this page, since they read as
              contradictory without this note (NPV negative + ROI positive;
              two different ROI figures on the same screen). */}
          {calculations.hasEnoughDataForProjection && (
            <p className={styles.financialTermsNote}>{buildFinancialTermsNote(locale, roiYears, { basis: requiredBasis ? 'required' : 'stated_budget', hasCapacityRoi: !!capacityView, hasRunningCost: runCost, headlineNet })}</p>
          )}

          {/* Window disclosure — only when the horizon is NOT the familiar 3
              years, so an extended window reads as a stated assumption rather
              than a moved goalpost. */}
          {roiWindowNote && <p className={styles.financialTermsNote}>{roiWindowNote}</p>}

          {/* Investment thresholds — what it would actually take. A report that
              only states the verdict leaves the client with a number they
              cannot act on; these two columns turn "your budget is too large"
              into "phase it at X, or widen scope until savings reach Y". */}
          {!requiredBasis && calculations.hasEnoughDataForProjection && investmentThresholds.length > 0 && (
            <div className={styles.thresholdBlock}>
              <span className={styles.thresholdLabel}>
                {locale === 'id' ? 'Ambang Investasi — Apa yang Dibutuhkan' : 'Investment Thresholds — What It Would Take'}
              </span>
              <p className={styles.thresholdIntro}>
                {locale === 'id'
                  ? <>Setiap uji keuangan di bawah dinilai pada jendela standar {THRESHOLD_WINDOW_YEARS} tahun — sengaja lebih ketat daripada jendela pelaporan di atas, karena pertanyaannya di sini adalah bagaimana mencapai imbal hasil lebih CEPAT — pada tingkat penghematan Anda saat ini ({fmtLocal(calculations.totalAnnualSavingsLocal)}/tahun) dan anggaran yang Anda masukkan ({fmtLocal(calculations.assumedBudgetMidpointLocal)}). Kolom kedua adalah investasi maksimal yang masih lolos uji itu; kolom ketiga adalah penghematan tahunan yang harus dicapai bila anggaran dipertahankan apa adanya.</>
                  : <>Each test below is appraised over a standard {THRESHOLD_WINDOW_YEARS}-year window — deliberately stricter than the reporting window above, because the question here is how to reach a return FASTER — at your current saving rate ({fmtLocal(calculations.totalAnnualSavingsLocal)}/yr) and your stated budget ({fmtLocal(calculations.assumedBudgetMidpointLocal)}). The second column is the largest investment that still clears the test; the third is the annual saving the programme must reach if the budget is held as stated.</>}
              </p>
              <div className={styles.thresholdTable}>
                <span className={styles.thresholdHead}>{locale === 'id' ? 'Uji keuangan' : 'Financial test'}</span>
                <span className={`${styles.thresholdHead} ${styles.thresholdHeadNum}`}>{locale === 'id' ? 'Investasi maksimal' : 'Max investment'}</span>
                <span className={`${styles.thresholdHead} ${styles.thresholdHeadNum}`}>{locale === 'id' ? 'Atau penghematan/tahun' : 'Or annual savings'}</span>
                {investmentThresholds.map((t) => (
                  <Fragment key={t.key}>
                    <span className={styles.thresholdCell}>
                      <span className={styles.thresholdTest}>
                        {thresholdTestLabel(t.key, locale)}
                        <span className={`${styles.thresholdStatus} ${t.clearedToday ? styles.thresholdStatusPass : styles.thresholdStatusFail}`}>
                          {t.clearedToday
                            ? (locale === 'id' ? '✓ TERPENUHI' : '✓ CLEARED')
                            : (locale === 'id' ? 'BELUM' : 'NOT YET')}
                        </span>
                      </span>
                    </span>
                    <span className={`${styles.thresholdCell} ${styles.thresholdCellNum}`}>
                      {fmtLocal(t.maxInvestmentLocal)}
                      {!t.clearedToday && t.investmentOvershootLocal ? (
                        <span style={{ display: 'block', fontSize: '0.72rem', fontWeight: 400, color: '#fbbf24' }}>
                          {locale === 'id' ? `${fmtLocal(t.investmentOvershootLocal)} di atas` : `${fmtLocal(t.investmentOvershootLocal)} over`}
                        </span>
                      ) : null}
                    </span>
                    <span className={`${styles.thresholdCell} ${styles.thresholdCellNum}`}>
                      {fmtLocal(t.requiredAnnualSavingsLocal)}
                      {!t.clearedToday && t.savingsShortfallLocal ? (
                        <span style={{ display: 'block', fontSize: '0.72rem', fontWeight: 400, color: '#fbbf24' }}>
                          {locale === 'id' ? `+${fmtLocal(t.savingsShortfallLocal)} lagi` : `+${fmtLocal(t.savingsShortfallLocal)} more`}
                        </span>
                      ) : null}
                    </span>
                  </Fragment>
                ))}
              </div>
              <p className={styles.thresholdFootnote}>
                {locale === 'id'
                  ? `Setiap baris berdiri sendiri: memenuhi uji teratas otomatis memenuhi uji di bawahnya. Payback ≤ ${TARGET_PAYBACK_MONTHS} bulan adalah uji paling ketat; NPV positif menuntut lebih dari ROI positif karena NPV memperhitungkan nilai waktu uang pada diskonto ${Math.round(((calculations as any).discountRate ?? 0.1) * 100)}%. Dua tuas praktisnya sama: fasekan implementasi agar masuk ke kolom "investasi maksimal", atau perluas cakupan otomasi sampai penghematan mencapai kolom "penghematan/tahun".`
                  : `Each row stands alone: clearing the top test clears everything below it. Payback within ${TARGET_PAYBACK_MONTHS} months is the strictest; a positive NPV demands more than a positive ROI because NPV prices in the time value of money at a ${Math.round(((calculations as any).discountRate ?? 0.1) * 100)}% discount rate. The two practical levers are the same in every row: phase the implementation down into the "max investment" column, or widen automation scope until savings reach the "annual savings" column.`}
              </p>
            </div>
          )}

          {(calculations as any).scenarioThreeYearROI && (() => {
            const c = calculations as any
            const npv = c.scenarioHorizonNPVLocal as { low: number | null; base: number | null; high: number | null } | undefined
            const hasNpv = !!npv && [npv.low, npv.base, npv.high].some((v) => v != null)
            const cells: Array<{ key: 'low' | 'base' | 'high'; cls: string; label: string }> = [
              { key: 'low', cls: styles.scenarioCellLow, label: locale === 'id' ? 'Konservatif' : 'Conservative' },
              { key: 'base', cls: styles.scenarioCellBase, label: locale === 'id' ? 'Dasar' : 'Base' },
              { key: 'high', cls: styles.scenarioCellHigh, label: locale === 'id' ? 'Optimistis' : 'Optimistic' },
            ]
            return (
              <div className={styles.scenarioRow}>
                <span className={styles.scenarioLabel}>
                  {hasNpv
                    ? (locale === 'id' ? `Kisaran ${npvLabel(roiYears, 'id')}` : `${npvLabel(roiYears, 'en')} range`)
                    : (locale === 'id' ? `Kisaran ${roiLabel(roiYears, 'id')}` : `${roiLabel(roiYears, 'en')} range`)}
                </span>
                <div className={styles.scenarioGrid}>
                  {cells.map((cell) => (
                    <div key={cell.key} className={`${styles.scenarioCell} ${cell.cls}`}>
                      <span className={styles.scenarioCellLabel}>{cell.label}</span>
                      <span className={styles.scenarioCellValue}>
                        {hasNpv ? fmtLocal(npv![cell.key]) : fmtRoi(c.scenarioThreeYearROI[cell.key], locale)}
                      </span>
                      {hasNpv && (
                        <span className={styles.scenarioCellSub}>
                          {locale === 'id' ? 'ROI ' : 'ROI '}{fmtRoi(c.scenarioThreeYearROI[cell.key], locale)}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
                <span className={styles.scenarioNote}>
                  {locale === 'id'
                    ? `Kisaran mencerminkan efisiensi otomasi 50%–90%; skenario dasar menggunakan ${Math.round((calculations.efficiencyFactor ?? 0.75) * 100)}%. NPV dan payback adalah angka utama; ROI adalah pendamping dan bisa sangat tinggi karena dihitung atas biaya yang bisa diberi harga saja.`
                    : `Range reflects 50%–90% automation efficiency; base case uses ${Math.round((calculations.efficiencyFactor ?? 0.75) * 100)}%. NPV and payback are the headline; ROI is the companion and can be very high because it is computed over the costs that could be priced.`}
                </span>
                {/* Only when a running cost exists AND the headline is not already net: otherwise there is no gross figure
                    to bridge to, and saying the scenarios are "net of running costs" would describe a cost that is not there. */}
                {runCost && !headlineNet && (
                  <span className={styles.scenarioNote}>
                    {locale === 'id'
                      ? `Skenario di atas bersifat bersih (NET, setelah biaya operasional berjalan). ${roiLabel(roiYears, 'id')} kotor (sebelum biaya berjalan, lihat Metodologi Langkah 6 di bawah) = ${fmtRoi(calculations.threeYearROIPercent, locale)} — bukan kesalahan, dua ukuran yang berbeda.`
                      : `The scenarios above are NET (after ongoing running costs). The gross ${roiLabel(roiYears, 'en')} (before ongoing costs, see Methodology Step 6 below) = ${fmtRoi(calculations.threeYearROIPercent, locale)} — not an error, just a different measure.`}
                  </span>
                )}
              </div>
            )
          })()}

          {calculations.hasEnoughDataForProjection && (
            <ROISensitivityTornado
              sensitivity={roiSensitivity}
              baseValueLocal={totalAnnualSavingsLocal}
              baseBoundLabel={`${Math.round((calculations.efficiencyFactor ?? 0.75) * 100)}%`}
              formatter={fmtLocal}
              locale={locale}
            />
          )}

          {calculations.hasEnoughDataForProjection && (
            <EfficiencyWhatIfSlider
              context={context}
              calculations={calculations}
              fmtLocal={fmtLocal}
              formatMonths={(v: number | null | undefined) => formatMonths(v, locale)}
              formatPercent={(v: number | null | undefined) => formatPercent(v, locale)}
              locale={locale}
            />
          )}

          {calculations.hasEnoughDataForProjection && (
            <div className={styles.assumptionsNote}>
              <p className={styles.assumptionsTitle}>{locale === 'id' ? 'Bagaimana angka-angka ini dihitung' : 'How these figures were calculated'}</p>
              <p className={styles.assumptionsIntro}>{buildMethodologyIntro(locale)}</p>
              <ul className={styles.assumptionsList}>
                <li className={styles.stepRow}>
                  <span className={styles.stepLabel}>{locale === 'id' ? 'Langkah 1 — Kapasitas tim yang dipulihkan/tahun' : 'Step 1 — Recovered team capacity/year'}</span>
                  <span className={styles.stepValue}>
                    {locale === 'id' ? (
                      <>
                        {calculations.hoursReclaimedPerYear} jam
                        {' = '}jam manual/minggu × 52 minggu × kesenjangan otomasi × {Math.round((calculations.efficiencyFactor ?? 0.75) * 100)}% faktor efisiensi
                      </>
                    ) : (
                      <>
                        {calculations.hoursReclaimedPerYear} hrs
                        {' = '}manual hours/week × 52 weeks × automation gap × {Math.round((calculations.efficiencyFactor ?? 0.75) * 100)}% efficiency factor
                      </>
                    )}
                  </span>
                </li>
                <li className={styles.stepRow}>
                  <span className={styles.stepLabel}>{locale === 'id' ? 'Langkah 2 — Value tenaga kerja yang dipulihkan' : 'Step 2 — Recovered labor value'}</span>
                  <span className={styles.stepValue}>
                    {locale === 'id' ? (
                      <>
                        {fmtLocal(calculations.annualLaborSavingsLocal)} = {calculations.hoursReclaimedPerYear} jam × <strong>{fmtLocal(calculations.assumedHourlyRateLocal)}/jam</strong>
                        {(() => {
                          const bench = getLabourBenchmark(currencyCode)
                          if (!bench || !bench.floorLabelId) return null
                          return (
                            <span style={{ display: 'block', opacity: 0.65, fontSize: '0.82rem', marginTop: 4 }}>
                              {locale === 'id'
                                ? `Benchmark: ${bench.labelId} (${fmtLocal(bench.monthlyAnchorLocal)}/bln) · lantai legal: ${bench.floorLabelId} (${fmtLocal(bench.floorMonthlyAnchor)}/bln)`
                                : `Benchmark: ${bench.labelEn} (${fmtLocal(bench.monthlyAnchorLocal)}/mo) · legal floor: ${bench.floorLabelEn} (${fmtLocal(bench.floorMonthlyAnchor)}/mo)`}
                            </span>
                          )
                        })()}
                        {(calculations as any).hourlyRateSource === 'user'
                          ? ' (biaya per jam yang Anda isi)'
                          : calculations.smallTeamRateApplied
                          ? ` (tarif biaya peluang untuk tim 1–5 FTE — 50% dari benchmark ${calculations.rateBenchmarkLabelId ?? 'industri'})`
                          : ` (benchmark ${calculations.rateBenchmarkLabelId ?? 'industri'})`}
                      </>
                    ) : (
                      <>
                        {fmtLocal(calculations.annualLaborSavingsLocal)} = {calculations.hoursReclaimedPerYear} hrs × <strong>{fmtLocal(calculations.assumedHourlyRateLocal)}/hr</strong>
                        {(() => {
                          const bench = getLabourBenchmark(currencyCode)
                          if (!bench || !bench.floorLabelEn) return null
                          return (
                            <span style={{ display: 'block', opacity: 0.65, fontSize: '0.82rem', marginTop: 4 }}>
                              {`Benchmark: ${bench.labelEn} (${bench.monthlyAnchorLocal.toLocaleString('en-US')}/mo) · legal floor: ${bench.floorLabelEn} (${bench.floorMonthlyAnchor.toLocaleString('en-US')}/mo)`}
                            </span>
                          )
                        })()}
                        {(calculations as any).hourlyRateSource === 'user'
                          ? ' (your stated hourly cost)'
                          : calculations.smallTeamRateApplied
                          ? ` (opportunity-cost rate for teams of 1–5 FTEs — 50% of ${calculations.rateBenchmarkLabel ?? 'industry'} benchmark)`
                          : ` (${calculations.rateBenchmarkLabel ?? 'industry'} benchmark)`}
                      </>
                    )}
                  </span>
                </li>
                <li className={styles.stepRow}>
                  <span className={styles.stepLabel}>{locale === 'id' ? 'Langkah 3 — Value efisiensi proses' : 'Step 3 — Process efficiency value'}</span>
                  <span className={styles.stepValue}>
                    {locale === 'id'
                      ? `${fmtLocal(calculations.annualProcessSavingsLocal)} = 20% dari penghematan tenaga kerja (pengurangan overhead operasional — estimasi benchmark internal)`
                      : `${fmtLocal(calculations.annualProcessSavingsLocal)} = 20% of labor savings (operational overhead reduction — internal benchmark estimate)`}
                  </span>
                </li>
                {runCost && (
                <li className={styles.stepRow}>
                  <span className={styles.stepLabel}>{locale === 'id' ? 'Biaya operasional berjalan' : 'Ongoing run cost'}</span>
                  <span className={styles.stepValue}>
                    {locale === 'id'
                      ? `${fmtLocal((calculations as any).annualOngoingCostLocal)} / tahun = ${Math.round(((calculations as any).ongoingCostRate ?? 0.2) * 100)}% dari investasi awal (lisensi, pemeliharaan, dukungan). Angka bersih dan payback dihitung setelah biaya ini.`
                      : `${fmtLocal((calculations as any).annualOngoingCostLocal)} / year = ${Math.round(((calculations as any).ongoingCostRate ?? 0.2) * 100)}% of the initial investment (licenses, maintenance, support). Net figures and payback are computed after this cost.`}
                  </span>
                </li>
                )}
                <li className={styles.stepRow}>
                  <span className={styles.stepLabel}>{locale === 'id' ? 'Mata uang & sumber' : 'Currency & sources'}</span>
                  <span className={styles.stepValue}>
                    {locale === 'id'
                      ? `Kurs valuta asing per ${(calculations as any).fxAsOfId ?? (calculations as any).fxAsOf ?? getFxAsOfLabel('id')} (diperbarui otomatis setiap 2 jam dari data pasar langsung); faktor efisiensi 75% dan angka overhead proses 20% adalah estimasi benchmark internal, bukan jaminan khusus klien.`
                      : `FX rates as of ${(calculations as any).fxAsOf ?? getFxAsOfLabel()} (auto-refreshed every 2 hours from live market data); the 75% efficiency factor and 20% process-overhead figure are internal benchmark estimates, not client-specific guarantees.`}
                  </span>
                </li>
                <li className={styles.stepRow}>
                  <span className={styles.stepLabel}>{locale === 'id' ? 'Langkah 4 — Value bisnis yang dihasilkan' : 'Step 4 — Business value created'}</span>
                  <span className={styles.stepValue}>
                    <strong>{fmtLocal(calculations.totalAnnualSavingsLocal)}</strong> {locale === 'id' ? '= tenaga kerja + penghematan proses' : '= labor + process savings'}
                  </span>
                </li>
                {calculations.assumedBudgetMidpointLocal != null && (
                  <li className={styles.stepRow}>
                    <span className={styles.stepLabel}>{locale === 'id' ? 'Langkah 5 — Periode payback' : 'Step 5 — Payback period'}</span>
                    <span className={styles.stepValue}>
                      {calculations.paybackMonths != null ? formatPaybackCapped(calculations.paybackMonths, locale) : '—'}{' '}
                      = <strong>{fmtLocal(calculations.assumedBudgetMidpointLocal)}</strong> {locale === 'id' ? 'investasi ÷' : 'investment ÷'} {fmtLocal(calculations.totalAnnualSavingsLocal)}/{locale === 'id' ? 'thn' : 'yr'} × 12
                      {' '}{requiredBasis
                        ? (locale === 'id' ? '(investasi yang dibutuhkan tahun pertama)' : '(year-1 investment required)')
                        : (locale === 'id' ? '(titik tengah kisaran anggaran yang Anda pilih)' : '(midpoint of your selected budget range)')}
                    </span>
                  </li>
                )}
                {calculations.assumedBudgetMidpointLocal != null && (
                  <li className={styles.stepRow}>
                    <span className={styles.stepLabel}>{locale === 'id' ? `Langkah 6 — ${roiLabel(roiYears, 'id')}` : `Step 6 — ${roiLabel(roiYears, 'en')}`}</span>
                    <span className={styles.stepValue}>
                    <strong style={{ color: calculations.threeYearROIPercent != null && calculations.threeYearROIPercent < 0 ? '#f87171' : '#4ade80' }}>
                      {calculations.threeYearROIPercent != null ? `${formatPercent(calculations.threeYearROIPercent, locale)}` : '—'}
                    </strong>
                    {' = '}({fmtLocal(calculations.totalAnnualSavingsLocal)}/{locale === 'id' ? 'thn' : 'yr'} × {roiYears} − {fmtLocal(calculations.assumedBudgetMidpointLocal)}) ÷ {fmtLocal(calculations.assumedBudgetMidpointLocal)} × 100
                    </span>

                    {calculations.threeYearROIPercent != null && calculations.threeYearROIPercent < 0 && calculations.totalAnnualSavingsLocal != null && calculations.assumedBudgetMidpointLocal != null && (() => {
                      const savings3yr = calculations.totalAnnualSavingsLocal! * roiYears
                      const budget = calculations.assumedBudgetMidpointLocal!
                      const shortfall = budget - savings3yr
                      const breakEvenYears = budget / calculations.totalAnnualSavingsLocal!
                      const savingsNeededPerYear = budget / roiYears
                      return locale === 'id' ? (
                        <ul className={styles.roiNegativeList}>
                          <li className={styles.roiNegativeReason}>
                            <span className={styles.roiNegativeLabel}>⚠ Mengapa negatif?</span>
                            Penghematan kumulatif {roiYears} tahun Anda (<strong>{fmtLocal(savings3yr)}</strong>) kurang{' '}
                            <strong style={{ color: '#f87171' }}>{fmtLocal(shortfall)}</strong>{' '}
                            dari total investasi ({fmtLocal(budget)}). Titik impas berada pada{' '}
                            <strong>~{breakEvenYears.toFixed(1).replace('.', ',')} tahun</strong>, di luar jendela {roiYears} tahun.
                          </li>
                          <li className={styles.roiFixItem}>
                            <span className={styles.roiFixLabel}>Solusi A — Kurangi ruang lingkup anggaran awal</span>
                            Mulai dengan anggaran <strong>{fmtLocal(savings3yr)}</strong> atau lebih kecil.
                            Jumlah tersebut sepenuhnya kembali pada tahun ke-{roiYears} dengan tingkat penghematan Anda saat ini.
                          </li>
                          <li className={styles.roiFixItem}>
                            <span className={styles.roiFixLabel}>Solusi B — Tingkatkan kedalaman otomasi</span>
                            Otomasikan lebih banyak jam kerja atau tutup kesenjangan otomasi yang lebih besar untuk mendorong penghematan tahunan menjadi setidaknya{' '}
                            <strong>{fmtLocal(savingsNeededPerYear)}/tahun</strong> (saat ini {fmtLocal(calculations.totalAnnualSavingsLocal)}/tahun).
                          </li>
                        </ul>
                      ) : (
                        <ul className={styles.roiNegativeList}>
                          <li className={styles.roiNegativeReason}>
                            <span className={styles.roiNegativeLabel}>⚠ Why negative?</span>
                            Your {roiYears}-year cumulative savings (<strong>{fmtLocal(savings3yr)}</strong>) fall{' '}
                            <strong style={{ color: '#f87171' }}>{fmtLocal(shortfall)} short</strong>{' '}
                            of the full investment ({fmtLocal(budget)}). Break-even is at{' '}
                            <strong>~{breakEvenYears.toFixed(1)} years</strong>, outside the {roiYears}-year window.
                          </li>
                          <li className={styles.roiFixItem}>
                            <span className={styles.roiFixLabel}>Fix A — Reduce initial budget scope</span>
                            Start with a budget of <strong>{fmtLocal(savings3yr)}</strong> or less.
                            That amount is fully recovered by year {roiYears} at your current saving rate.
                          </li>
                          <li className={styles.roiFixItem}>
                            <span className={styles.roiFixLabel}>Fix B — Increase automation depth</span>
                            Automate more hours or close a larger automation gap to push annual savings to at least{' '}
                            <strong>{fmtLocal(savingsNeededPerYear)}/yr</strong> (currently {fmtLocal(calculations.totalAnnualSavingsLocal)}/yr).
                          </li>
                        </ul>
                      )
                    })()}

                    {calculations.threeYearROIPercent != null && calculations.threeYearROIPercent >= 0 &&
                      <span style={{ color: '#86efac', gridColumn: '2' }}>{locale === 'id' ? `✓ Sepenuhnya kembali dalam ${roiYears} tahun.` : `✓ Fully recovered within ${roiYears} years.`}</span>
                    }
                  </li>
                )}
              </ul>
            </div>
          )}
          <div className={styles.executiveInsight}>
            <span className={styles.executiveInsightLabel}>{locale === 'id' ? 'Wawasan Eksekutif' : 'Executive Insight'}</span>
            {financialInsight}
          </div>
          </>)}
        </div>

        {/* ── Operational Improvement Priorities ── */}
        {Array.isArray(roomForImprovement) && roomForImprovement.length > 0 && (
          <div id="section-improvement-priorities" className={styles.card}>
            <h2 className={styles.sectionLabel}>{locale === 'id' ? 'Prioritas Peningkatan Operasional' : 'Operational Improvement Priorities'}</h2>
            <p className={styles.improvementIntro}>
              {locale === 'id'
                ? 'Area yang diprioritaskan untuk diperkuat sebelum dan selama adopsi AI. Ini langsung menjadi masukan untuk Transformation Blueprint Anda.'
                : 'Prioritised areas to strengthen before and during AI adoption. These feed directly into your Transformation Blueprint.'}
            </p>
            <div className={styles.improvementList}>
              {roomForImprovement.map((item) => (
                <div key={item.id} className={styles.improvementItem}>
                  <div className={styles.improvementHeader}>
                    <span className={styles.improvementTitle}>{item.title}</span>
                    <span className={`${styles.improvementBadge} ${styles[`priority_${item.priority}`]}`}>
                      {locale === 'id'
                        ? `Prioritas ${item.priority === 'high' ? 'tinggi' : item.priority === 'medium' ? 'sedang' : 'rendah'}`
                        : `${item.priority} priority`}
                    </span>
                    <span className={styles.improvementArea}>
                      {locale === 'id'
                        ? ({ Process: 'Proses', Data: 'Data', Strategy: 'Strategi', People: 'SDM', Governance: 'Tata Kelola', 'Automation Coverage': 'Cakupan Otomasi' } as Record<string, string>)[item.area] ?? item.area
                        : item.area}
                    </span>
                  </div>
                  <div className={styles.improvementBody}>
                    <p className={styles.improvementField}>
                      <span className={styles.improvementFieldLabel}>{locale === 'id' ? 'Kondisi saat ini' : 'Current state'}</span>
                      {item.currentState}
                    </p>
                    <p className={styles.improvementField}>
                      <span className={styles.improvementFieldLabel}>{locale === 'id' ? 'Yang perlu diperbaiki' : 'What to improve'}</span>
                      {item.recommendedAction}
                    </p>
                    <p className={styles.improvementField}>
                      <span className={styles.improvementFieldLabel}>{locale === 'id' ? 'Dampak operasional' : 'Operational impact'}</span>
                      {item.operationalImpact}
                    </p>
                    {(() => {
                      // Phase 2.2 — "Evidence Used": the answers computeScoreDrivers
                      // already resolved for this item's dimension (or the raw
                      // automation/hours answers for the automation-gap item).
                      const evidence = buildEvidenceUsed(item, scoreDriversLocalized, context.quantitative, locale)
                      return evidence ? (
                        <p className={styles.improvementField}>
                          <span className={styles.improvementFieldLabel}>{locale === 'id' ? 'Bukti yang digunakan' : 'Evidence used'}</span>
                          {evidence.join(' → ')}
                        </p>
                      ) : null
                    })()}
                  </div>
                  <div className={styles.beforeAfter}>
                    <div className={`${styles.baCell} ${styles.baBefore}`}>
                      <span className={styles.baLabel}>{locale === 'id' ? 'Sebelum' : 'Before'}</span>
                      <span className={styles.baText}>{item.before}</span>
                    </div>
                    <div className={styles.baArrow} aria-hidden="true">
                      <ArrowRight size={20} strokeWidth={2} />
                    </div>
                    <div className={`${styles.baCell} ${styles.baAfter}`}>
                      <span className={styles.baLabel}>{locale === 'id' ? 'Setelah' : 'After'}</span>
                      <span className={styles.baText}>{item.after}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <div className={styles.executiveInsight}>
              <span className={styles.executiveInsightLabel}>{locale === 'id' ? 'Wawasan Eksekutif' : 'Executive Insight'}</span>
              {improvementsInsight}
            </div>
          </div>
        )}

        {/* ── Business Context — 2-column free-flow ── */}
        <div id="section-business-context" className={styles.card}>
          <h2 className={styles.sectionLabel}>{locale === 'id' ? 'Konteks Bisnis' : 'Business Context'}</h2>
          <div className={styles.contextColumns}>

            {/* Left column */}
            <div className={styles.contextCol}>
              <div className={styles.contextItem}>
                <span className={styles.contextLabel}>{locale === 'id' ? 'Tujuan Utama' : 'Primary Objective'}</span>
                <span className={`${styles.contextValue} ${!qualitative.primaryObjective ? styles.notProvided : ''}`}>
                  {qualVal(qualitative.primaryObjective)}
                </span>
              </div>
              <div className={styles.contextItem}>
                <span className={styles.contextLabel}>Compliance</span>
                {qualitative.compliance && qualitative.compliance.length > 0 ? (
                  <span className={styles.contextValueBullet}>
                    <span className={styles.contextBulletIcon}>▶</span>
                    <span className={styles.contextValue}>{qualVal(qualitative.compliance, 'compliance_requirements')}</span>
                  </span>
                ) : (
                  <span className={`${styles.contextValue} ${styles.notProvided}`}>{locale === 'id' ? 'Belum diberikan' : 'Not provided'}</span>
                )}
              </div>
              <div className={styles.contextItem}>
                <span className={styles.contextLabel}>{locale === 'id' ? 'Kapabilitas AI' : 'AI Capability'}</span>
                <span className={`${styles.contextValue} ${!qualitative.aiCapability ? styles.notProvided : ''}`}>
                  {qualVal(qualitative.aiCapability, 'internal_capability')}
                </span>
              </div>
              <div className={styles.contextItem}>
                <span className={styles.contextLabel}>{locale === 'id' ? 'Percobaan AI Sebelumnya' : 'Prior AI Attempts'}</span>
                <span className={`${styles.contextValue} ${!qualitative.priorAIAttempts ? styles.notProvided : ''}`}>
                  {qualVal(qualitative.priorAIAttempts, 'prior_ai_attempts')}
                </span>
              </div>
              <div className={styles.contextItem}>
                <span className={styles.contextLabel}>{locale === 'id' ? 'Konsekuensi Keterlambatan' : 'Delay Consequence'}</span>
                <span className={`${styles.contextValue} ${!qualitative.delayConsequence ? styles.notProvided : ''}`}>
                  {qualVal(qualitative.delayConsequence, 'delay_consequence')}
                </span>
              </div>
              <div className={styles.contextItem}>
                <span className={styles.contextLabel}>{locale === 'id' ? 'Residensi Data' : 'Data Residency'}</span>
                <span className={`${styles.contextValue} ${!qualitative.dataResidency ? styles.notProvided : ''}`}>
                  {qualVal(qualitative.dataResidency, 'data_residency')}
                </span>
              </div>
              {/* Slice-2 optional answers — rendered only when provided so
                  contexts predating the questions look unchanged. */}
              {qualitative.processOwnership ? (
                <div className={styles.contextItem}>
                  <span className={styles.contextLabel}>{locale === 'id' ? 'Kepemilikan Proses' : 'Process Ownership'}</span>
                  <span className={styles.contextValue}>{qualVal(qualitative.processOwnership, 'process_ownership')}</span>
                </div>
              ) : null}
              {qualitative.kpiBaseline ? (
                <div className={styles.contextItem}>
                  <span className={styles.contextLabel}>{locale === 'id' ? 'Baseline KPI Operasional' : 'Operational KPI Baselines'}</span>
                  <span className={styles.contextValue}>{qualVal(qualitative.kpiBaseline)}</span>
                </div>
              ) : null}
            </div>

            {/* Right column */}
            <div className={styles.contextCol}>
              <div className={styles.contextItem}>
                <span className={styles.contextLabel}>{locale === 'id' ? 'Kendala Utama' : 'Top Pain Points'}</span>
                {qualitative.topPainPoints ? (
                  <ul className={styles.contextBulletList}>
                    {quantifyPainPoints({
                      topPainPoints: qualitative.topPainPoints,
                      painPointHours: qualitative.painPointHours,
                      hoursReclaimedPerYear: calculations.hoursReclaimedPerYear,
                      assumedHourlyRateLocal: calculations.assumedHourlyRateLocal,
                    }).map((item, i) => {
                      const hoursLabel = formatPainPointHours(item, locale)
                      const displayCost = displayPainPointCost(item)
                      const costLabel = displayCost != null ? fmtLocal(displayCost) : null
                      return (
                        <li key={i} className={styles.contextBulletItem}>
                          <span className={styles.contextBulletIcon}>▶</span>
                          <span className={styles.contextValue}>
                            {item.label}
                            {hoursLabel ? (
                              <>
                                {' — '}
                                <span className={styles.contextBulletFigure}>{hoursLabel}</span>
                                {costLabel ? ` (~${costLabel}/${locale === 'id' ? 'thn' : 'yr'})` : ''}
                              </>
                            ) : null}
                          </span>
                        </li>
                      )
                    })}
                  </ul>
                ) : (
                  <span className={`${styles.contextValue} ${styles.notProvided}`}>{locale === 'id' ? 'Belum diberikan' : 'Not provided'}</span>
                )}
              </div>
              <div className={styles.contextItem}>
                <span className={styles.contextLabel}>{locale === 'id' ? 'Pendekatan Implementasi' : 'Implementation Approach'}</span>
                <span className={`${styles.contextValue} ${!qualitative.implementApproach ? styles.notProvided : ''}`}>
                  {qualVal(qualitative.implementApproach, 'preferred_approach')}
                </span>
              </div>
              <div className={styles.contextItem}>
                <span className={styles.contextLabel}>{locale === 'id' ? 'Keselarasan Executive' : 'Leadership Alignment'}</span>
                <span className={`${styles.contextValue} ${!qualitative.leadershipAlignment ? styles.notProvided : ''}`}>
                  {qualVal(qualitative.leadershipAlignment, 'leadership_alignment')}
                </span>
              </div>
              <div className={styles.contextItem}>
                <span className={styles.contextLabel}>{locale === 'id' ? 'Sumber Resistensi' : 'Resistance Sources'}</span>
                <span className={`${styles.contextValue} ${!qualitative.resistanceSources || qualitative.resistanceSources.length === 0 ? styles.notProvided : ''}`}>
                  {qualVal(qualitative.resistanceSources)}
                </span>
              </div>
              <div className={styles.contextItem}>
                <span className={styles.contextLabel}>{locale === 'id' ? 'Toleransi Risiko' : 'Error Tolerance'}</span>
                <span className={`${styles.contextValue} ${!qualitative.errorTolerance ? styles.notProvided : ''}`}>
                  {qualVal(qualitative.errorTolerance, 'risk_tolerance')}
                </span>
              </div>
            </div>

          </div>
        </div>

        {/* ── AI Enablement (closing section) ── */}
        <div id="section-ai-enablement" className={styles.card}>
          <h2 className={styles.sectionLabel}>{locale === 'id' ? 'Pemanfaatan AI' : 'AI Enablement'}</h2>
          <p className={styles.aiEnablementText}>{aiEnablement}</p>
        </div>

        {/* ── Generate Blueprint CTA ── */}
        <div className={styles.blueprintCta}>
          <div className={styles.blueprintCtaLeft}>
            <h2 className={styles.blueprintCtaTitle}>{locale === 'id' ? 'Transformation Blueprint' : 'Transformation Blueprint'}</h2>
            <p className={styles.blueprintCtaText}>
              {locale === 'id'
                ? 'Dengan hasil diagnostik ini, Transformation Blueprint Anda siap untuk dibuat. Blueprint + Transformation Roadmap mengubah wawasan ini menjadi arsitektur yang siap diterapkan dan rencana eksekusi yang dapat ditindaklanjuti.'
                : 'With this diagnostic result, your Transformation Blueprint is ready to generate. The Blueprint + Transformation Roadmap turn these insights into a deployment-ready architecture and an actionable execution plan.'}
            </p>
          </div>
          <div className={styles.blueprintCtaRight}>
            {isGeneratingBlueprint && (
              <div className={styles.blueprintProgress} role="progressbar" aria-valuenow={blueprintPercent} aria-valuemin={0} aria-valuemax={100}>
                <div className={styles.blueprintProgressTrack}>
                  <div className={styles.blueprintProgressFill} style={{ width: `${blueprintPercent}%` }} />
                </div>
                <div className={styles.blueprintProgressLabel}>
                  <span>{blueprintPercent}%</span>
                  <span>
                    {formatElapsed(blueprintElapsedSec)}
                    {' · '}
                    {locale === 'id' ? 'estimasi 1-2 menit' : 'estimated 1-2 min'}
                  </span>
                </div>
              </div>
            )}
            <div className={styles.blueprintCtaActions}>
              <button
                className={styles.generateBlueprintButton}
                onClick={handleGenerateBlueprint}
                disabled={isGeneratingBlueprint}
              >
                <span>{isGeneratingBlueprint ? (locale === 'id' ? 'Membuat…' : 'Generating…') : (locale === 'id' ? 'Buat Blueprint' : 'Generate Blueprint')}</span>
                <svg className={styles.generateBlueprintArrow} width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path d="M3 8h10M9 3.5 13.5 8 9 12.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
              <span className={styles.blueprintPrice}>{locale === 'id' ? `Termasuk dalam paket mulai $${STARTER_PACKAGE_PRICE_USD}` : `Included in packages from $${STARTER_PACKAGE_PRICE_USD}`}</span>
            </div>
            <button
              type="button"
              className={styles.advisoryLink}
              onClick={() => setIsAdvisoryModalOpen(true)}
            >
              {locale === 'id' ? 'Ingin penjelasan langsung? Bicara dengan tim advisory kami' : 'Prefer a guided walkthrough? Talk to our advisory team'}
            </button>
          </div>
        </div>

      </div>

      <SectionNavRail sections={navSections} locale={locale} />
      </div>

      <AdvisoryContactModal
        open={isAdvisoryModalOpen}
        onClose={() => setIsAdvisoryModalOpen(false)}
        companyName={context.company}
        locale={locale}
      />
    </div>
  )
}
