import { handleUpgradeRequired } from '@/lib/planAccess'
import {
  PhaseId,
  PhaseConfig,
  DeepDiagnosticProgress,
  DeepDiagnosticResponse,
  DeepDiagnosticResult
} from '@/types/deepDiagnostic'
import type { BlueprintV1 } from '@/types/blueprint'
import {
  saveDeepDiagnosticResult as _remoteSaveResult,
  loadDeepDiagnosticResult as _remoteLoadResult,
} from '@/lib/reportStorage'
import { getUser } from '@/lib/auth'
import { FX_AS_OF } from '@/lib/currencyConfig'
import { getRate, getFxAsOfLabel, ensureLiveRates } from '@/lib/liveRates'
import { asset } from '@/lib/asset'
// Generators now check the runs included with a purchase, so they need the
// caller's token (authedFetch also refreshes it once on a 401).
import { authedFetch } from '@/lib/deployAuth'
import { DEEP_DIAGNOSTIC_PHASES } from '@/constants/deepDiagnosticQuestions'
import { ID_QUESTION_COPY } from '@/constants/deepDiagnosticQuestionsId'

export type Locale = 'en' | 'id'

const QUESTION_OPTIONS_BY_ID: Record<string, string[]> = (() => {
  const map: Record<string, string[]> = {}
  for (const phase of DEEP_DIAGNOSTIC_PHASES) {
    for (const q of phase.questions) {
      if (q.options) map[q.id] = q.options
    }
  }
  return map
})()

/**
 * Translates a stored canonical (English) answer string back to its Bahasa
 * Indonesia display label, reusing the exact same dictionary the intake flow
 * uses (constants/deepDiagnosticQuestionsId.ts) so wording stays consistent
 * wherever the same answer is quoted — in the intake review page and here,
 * in the report narrative. Falls back to the raw value when no translation
 * exists (e.g. the question has no options, or the value is free text).
 */
export function humanizeAnswerId(questionId: string, value: string | undefined | null): string {
  if (!value) return ''
  const canonicalOptions = QUESTION_OPTIONS_BY_ID[questionId]
  if (!canonicalOptions) return value
  const idx = canonicalOptions.indexOf(value)
  if (idx < 0) return value
  return ID_QUESTION_COPY[questionId]?.options?.[idx] ?? value
}

// Re-export so callers (summary/final-result pages) can prefetch live FX
// before running the deterministic ROI computation.
export { ensureLiveRates }

// In-memory fallback when localStorage is unavailable
let _memoryProgress: DeepDiagnosticProgress | null = null

export interface BlueprintGenerationProgress {
  elapsedMs: number
  /** 0-100. Estimated — the backend has no real completion fraction to report,
   *  only "still running"/"done" — so this is time-based, not measured. */
  percent: number
}

// Real generation is a single large structured LLM completion (deployment
// plan, workflow modules, risk assessment, ROI narrative) and typically
// finishes in ~60-90s. Used only to drive the progress bar's ease-out curve —
// never to cut generation short (the actual poll loop in generateBlueprint
// runs up to 480s regardless of this estimate).
const EXPECTED_BLUEPRINT_DURATION_MS = 75_000

/**
 * Time-based progress estimate for the Generate Blueprint button. Eases
 * toward 95% and deliberately never reaches 100% on its own — the real
 * completion (or a slower-than-usual run) always supplies the final jump, so
 * the bar never lies about being done before the server confirms it.
 */
export function estimateBlueprintProgress(elapsedMs: number): BlueprintGenerationProgress {
  const percent = Math.round(95 * (1 - Math.exp(-elapsedMs / EXPECTED_BLUEPRINT_DURATION_MS)))
  return { elapsedMs, percent }
}

export class DeepDiagnosticService {
  private static readonly STORAGE_KEY = 'aivory_deep_diagnostic'
  private static readonly RESULT_KEY = 'aivory_deep_result'

  static saveProgress(progress: DeepDiagnosticProgress): void {
    try {
      const data = { ...progress, lastUpdated: new Date().toISOString() }
      localStorage.setItem(this.STORAGE_KEY, JSON.stringify(data))
    } catch (error) {
      console.error('[DeepDiagnostic] Failed to save progress:', error)
      _memoryProgress = { ...progress, lastUpdated: new Date().toISOString() }
    }
  }

  static loadProgress(): DeepDiagnosticProgress | null {
    try {
      const stored = localStorage.getItem(this.STORAGE_KEY)
      if (!stored) return _memoryProgress
      const progress = JSON.parse(stored) as DeepDiagnosticProgress
      if (!progress.phases || !progress.currentPhase) {
        console.warn('[DeepDiagnostic] Invalid stored data, clearing')
        this.clearProgress()
        return null
      }
      return progress
    } catch (error) {
      console.error('[DeepDiagnostic] Failed to load progress:', error)
      return _memoryProgress
    }
  }

  static clearProgress(): void {
    try {
      localStorage.removeItem(this.STORAGE_KEY)
    } catch (error) {
      console.error('[DeepDiagnostic] Failed to clear progress:', error)
    }
    _memoryProgress = null
  }

  static async submitDiagnostic(
    organizationId: string,
    phases: Record<PhaseId, Record<string, any>>
  ): Promise<DeepDiagnosticResponse> {
    // 1) Enqueue the deep diagnostic — the bridge returns a job_id immediately.
    let submitRes: Response
    try {
      submitRes = await authedFetch(asset('/api/diagnostics/run'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ organization_id: organizationId, mode: 'deep', phases }),
      })
    } catch (err: any) {
      throw new Error(err?.message || 'Failed to submit diagnostic')
    }
    if (!submitRes.ok) {
      const error = await submitRes.json().catch(() => ({ message: 'Failed to submit diagnostic' }))
      // Free diagnostics used up: the server answers NO_RUNS_LEFT (402).
      if (submitRes.status === 402) {
        handleUpgradeRequired(402, { ...error, code: 'UPGRADE_REQUIRED' }, 'Diagnostics')
      }
      throw new Error(error.message || 'Failed to submit diagnostic')
    }
    const queued = await submitRes.json().catch(() => ({} as any))
    const jobId = queued?.job_id
    if (!jobId) throw new Error('Invalid response format from server')

    // 2) Poll for the result until complete (avoids the Cloudflare ~100s timeout
    //    that broke the old synchronous request).
    // 300s: the backend now retries once on failure (diagnosticQueue.add
    // attempts:2, 5s backoff — added 2026-08-25, see vps-bridge server.js)
    // and each attempt has its own 115s OpenRouter timeout, so a genuine
    // worst case is ~235s. The previous 180s deadline was already shorter
    // than that before the retry even existed — same class of bug as the
    // blueprint poll deadline (see that deadline's comment below).
    const deadline = Date.now() + 300_000
    const POLL_INTERVAL_MS = 3_000
    while (Date.now() < deadline) {
      await new Promise(r => setTimeout(r, POLL_INTERVAL_MS))
      let pollRes: Response
      try {
        pollRes = await authedFetch(asset(`/api/diagnostics/result/${jobId}`))
      } catch {
        continue // transient network blip — keep polling
      }
      if (!pollRes.ok) {
        const error = await pollRes.json().catch(() => ({ message: 'Diagnostic failed' }))
        throw new Error(error.message || 'Diagnostic failed')
      }
      const data = await pollRes.json().catch(() => ({} as any))
      if (data?.status && data.status !== 'success') continue // still running

      const result = data as DeepDiagnosticResponse
      if (!result.diagnostic_id) throw new Error('Invalid response format from server')
      if (
        typeof (result as any).ai_readiness_score === 'number' &&
        typeof result.score !== 'number'
      ) {
        (result as any).score = (result as any).ai_readiness_score
      }
      if (typeof result.score !== 'number') throw new Error('Invalid response format from server')
      return result
    }
    throw new Error('Diagnostic timed out. Please try again.')
  }

  /**
   * Saves a diagnostic result.
   * localStorage write-through + per-user server sync (keyed by the signed-in
   * user's JWT inside lib/reportStorage — no org/user id is passed).
   */
  static saveResult(result: DeepDiagnosticResult): void {
    // reportStorage writes localStorage synchronously before the server POST,
    // so synchronous readers see the value immediately.
    _remoteSaveResult(result).catch((err) => {
      // Both stores failed — log but don't crash the caller
      console.error('[DeepDiagnostic] saveResult failed:', err)
    })
  }

  /**
   * Loads a diagnostic result.
   * Returns the localStorage value synchronously (callers depend on the sync
   * shape) and refreshes the cache from the per-user server row in the
   * background for the next load.
   */
  static loadResult(): DeepDiagnosticResult | null {
    if (typeof window === 'undefined') return null

    const localResult = (() => {
      try {
        const stored = localStorage.getItem(this.RESULT_KEY)
        if (!stored) return null
        const result = JSON.parse(stored) as DeepDiagnosticResult
        const hasScore =
          typeof result.score === 'number' ||
          typeof (result as any).ai_readiness_score === 'number'
        if (!result.diagnostic_id || !hasScore) {
          console.warn('[DeepDiagnostic] Invalid result data, clearing')
          this.clearResult()
          return null
        }
        if (typeof result.score !== 'number' && typeof (result as any).ai_readiness_score === 'number') {
          (result as any).score = (result as any).ai_readiness_score
        }
        return result
      } catch (error) {
        console.error('[DeepDiagnostic] Failed to load result:', error)
        return null
      }
    })()

    // Background sync: refresh the localStorage cache from Postgres
    _remoteLoadResult().catch(() => { /* silent — localStorage already returned */ })

    return localResult
  }

  static clearResult(): void {
    try {
      localStorage.removeItem(this.RESULT_KEY)
    } catch (error) {
      console.error('[DeepDiagnostic] Failed to clear result:', error)
    }
  }

  static async generateBlueprint(
    diagnosticId: string,
    organizationId?: string,
    objective: string = 'Operational health improvement',
    diagnosticData?: Record<string, any>,
    locale: 'en' | 'id' = 'en',
    onProgress?: (progress: BlueprintGenerationProgress) => void
  ): Promise<BlueprintV1> {
    // Blueprint runs are attributed to the signed-in user, not a shared demo
    // key or a collision-prone company name.
    const orgId = organizationId?.trim() || getUser()?.user_id || 'current'
    const startedAt = Date.now()
    const reportProgress = () => onProgress?.(estimateBlueprintProgress(Date.now() - startedAt))
    reportProgress()

    // 1) Enqueue — the bridge returns a job_id immediately (2026-08-09: moved
    // off a single held request, which can't survive Cloudflare's ~100-120s
    // edge timeout on the 1-5+ minute real generation time). See
    // app/api/blueprints/generate/route.ts + .../result/[jobId]/route.ts.
    let submitRes: Response
    try {
      // asset() prepends the /dashboard basePath — raw fetch() paths don't
      // get it automatically (same gotcha as the PDF cover assets).
      submitRes = await authedFetch(asset('/api/blueprints/generate'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          diagnostic_id: diagnosticId,
          organization_id: orgId,
          objective,
          locale,
          ...(diagnosticData ? { diagnostic_data: diagnosticData } : {}),
        }),
      })
    } catch (err: any) {
      throw new Error(err?.message || 'Failed to generate blueprint')
    }
    if (!submitRes.ok) {
      const error = await submitRes.json().catch(() => ({ message: 'Failed to generate blueprint' }))
      throw new Error(error.message || 'Failed to generate blueprint')
    }
    const queued = await submitRes.json().catch(() => ({} as any))
    const jobId = queued?.job_id
    if (!jobId) throw new Error('Invalid response format from server')

    // 2) Poll for the result until complete.
    // 1200s: must comfortably exceed the backend's true worst case, not just
    // typical. BullMQ retries a failed job once (attempts:2, 5s backoff), and
    // each attempt now runs up to 4 tiers before giving up: 90s (fast) +
    // 300s (fallback, reasoning-on) + 60s + 60s (two failover models,
    // qwen3-235b-a22b then qwen3.6-plus) — worst case ~1025s. The previous
    // 480s deadline was shorter than even the pre-tiering worst case, so the
    // frontend could time out and show "please try again" for a job the
    // backend's own retry would have completed seconds later.
    const deadline = Date.now() + 1_200_000
    const POLL_INTERVAL_MS = 5_000
    let blueprint: BlueprintV1 | null = null
    while (Date.now() < deadline) {
      await new Promise(r => setTimeout(r, POLL_INTERVAL_MS))
      reportProgress()
      let pollRes: Response
      try {
        pollRes = await authedFetch(asset(`/api/blueprints/result/${jobId}`))
      } catch {
        continue // transient network blip — keep polling
      }
      if (!pollRes.ok) {
        const error = await pollRes.json().catch(() => ({ message: 'Blueprint generation failed' }))
        throw new Error(error.message || 'Blueprint generation failed')
      }
      const data = await pollRes.json().catch(() => ({} as any))
      if (data?.jobStatus && data.jobStatus !== 'completed') continue // still running
      blueprint = data as BlueprintV1
      break
    }
    if (!blueprint) throw new Error('Blueprint generation timed out. Please try again.')
    onProgress?.({ elapsedMs: Date.now() - startedAt, percent: 100 })

    // Dual-write blueprint to Postgres (per signed-in user) + localStorage
    const { saveBlueprint: _remoteSaveBlueprint } = await import('@/lib/reportStorage')
    _remoteSaveBlueprint(blueprint).catch((err) => {
      console.error('[DeepDiagnostic] generateBlueprint server save failed:', err)
    })

    return blueprint
  }

  static validatePhase(
    phase: PhaseConfig,
    responses: Record<string, any>
  ): Record<string, string> {
    const errors: Record<string, string> = {}

    for (const question of phase.questions) {
      if (!question.required) continue
      const value = responses[question.id]

      if (value === undefined || value === null || value === '' || (typeof value === 'string' && value.trim() === '')) {
        errors[question.id] = 'This field is required'
        continue
      }

      if (question.type === 'multiselect' && Array.isArray(value) && value.length === 0) {
        errors[question.id] = 'Please select at least one option'
      }

      if (question.validation) {
        const { minLength, maxLength, min, max, pattern } = question.validation

        if (typeof value === 'string') {
          if (minLength && value.length < minLength)
            errors[question.id] = `Minimum ${minLength} characters required`
          if (maxLength && value.length > maxLength)
            errors[question.id] = `Maximum ${maxLength} characters allowed`
          if (pattern && !new RegExp(pattern).test(value))
            errors[question.id] = 'Invalid format'
        }

        if (typeof value === 'number') {
          if (min !== undefined && value < min) errors[question.id] = `Minimum value is ${min}`
          if (max !== undefined && value > max) errors[question.id] = `Maximum value is ${max}`
        }
      }
    }

    return errors
  }
}

// ============================================================================
// buildDiagnosticContext
// ============================================================================

import type {
  DiagnosticAnswers,
  DiagnosticContext,
  ROIProjection,
  DimensionScores,
  DimensionKey,
  MaturityLevel,
  RankedOpportunity,
  RiskFlag,
  OpportunityQuadrant,
  OpportunityTrainingTrack,
  ImprovementItem,
  RfiAnswerKey,
} from '@/types/diagnostic'
import { parseCurrencyCode, formatLocalAmount, type CurrencyCode } from '@/lib/resultFormatters'
import { getBudgetBands, getLabourBenchmark, resolveBandMidpointUSD, isBandForCurrency } from '@/lib/currencyBands'
import { TIER_MONTHLY_PRICE_USD, FULLSTACK_PACKAGE_PRICE_USD, FULLSTACK_INCLUDED_PLAN_MONTHS } from '@/lib/tiers'
import { planForTeam, SOLO_COMPANY_SIZE } from '@/lib/planForTeam'
import { detectContradictions } from '@/lib/diagnosticContradictions'
import { processEngineMode } from '@/lib/processEngineMode'
import { detectProcesses, matchProcessesLocally, validateMatches, type ProcessMatch } from '@/lib/processMatching'
import { allocateProcesses, buildProcessOpportunities } from '@/lib/processRecommendations'
import { buildFigureOrigins } from '@/lib/figureOrigins'
import { buildEvidenceGaps } from '@/lib/evidenceGaps'
import type { SpreadsheetQuality } from '@/lib/spreadsheetQuality'
import type { SopProfile } from '@/lib/sopEvidence'
import type { RequiredInvestment, SoftwareCostLine, UnpricedItem, TeamSizeNeeded } from '@/types/diagnostic'
import { selectSoftwareRecommendations, selectSoftwareForContext, resolveMarket, type SoftwarePick } from '@/lib/softwareCatalog'
import { normalizeIndustryKey } from '@/lib/industryBenchmarks'

// ---- String normalization helper ----
// FIX #1: Normalize em-dash / en-dash / non-breaking spaces to regular hyphen+space
// so map lookups work regardless of how the form encodes the string.
function normalizeStr(s: string | undefined): string {
  if (!s) return ''
  return s
    .replace(/[–—]/g, '-')       // em/en dash → hyphen
    .replace(/\u00A0/g, ' ')     // non-breaking space → space
    .trim()
}

/**
 * Substring match against an answer that may be a single string (radio,
 * legacy saved answers) or a string[] (multiselect — data_infrastructure,
 * data_capture_method, delay_consequence went multi-pick 2026-08-25).
 * String path = legacy substring semantics; array path = true if ANY chosen
 * option contains the needle. Null-safe.
 */
function answerIncludes(answer: string | string[] | undefined | null, needle: string): boolean {
  if (!answer) return false
  if (typeof answer === 'string') return answer.includes(needle)
  if (Array.isArray(answer)) return answer.some((v) => typeof v === 'string' && v.includes(needle))
  return false
}

// ---- Numeric extraction helpers ----

// FIX #2: parsePct now returns the MIDPOINT for range strings like "10–25%"
// instead of just the first number. First-number-only caused 10% to be used
// everywhere instead of the correct 17.5% midpoint.
function parsePct(val: string | undefined): number | null {
  if (!val) return null
  const norm = normalizeStr(val)
  const rangeMatch = norm.match(/(\d+)\s*-\s*(\d+)/)
  if (rangeMatch) {
    return (parseInt(rangeMatch[1], 10) + parseInt(rangeMatch[2], 10)) / 2
  }
  const single = norm.match(/(\d+)/)
  return single ? parseInt(single[1], 10) : null
}

// FIX #3: locale-agnostic — extracts $Nk figures directly instead of matching
// the surrounding phrase, so every locale's submission resolves.
// 2026-08-25: currency-aware. When the caller knows the answer's currency,
// the per-currency band tables (lib/currencyBands.ts) are matched FIRST —
// this is what makes IDR juta/miliar bands, AED/SAR/OMR rial bands etc.
// resolve to real USD midpoints. The legacy $Nk parser stays as the fallback
// for old saved answers and for currencies still on the USD band set.
export function parseBudgetMidpointUSD(val: string | undefined, currencyCode: CurrencyCode = 'USD'): number | null {
  if (!val) return null
  const fromBand = resolveBandMidpointUSD('budget', currencyCode, val)
  if (fromBand !== null) return fromBand
  // Bands that exist but carry no figure ('Not applicable'/'Tidak berlaku')
  // must NOT fall through to legacy parsing — they'd otherwise hit the
  // $Nk regex and return null anyway, but being explicit keeps intent clear.
  const bands = getBudgetBands(currencyCode)
  if (bands.some((b) => b.en === val || b.id === val)) return null
  const norm = normalizeStr(val)
  const nums = [...norm.matchAll(/\$?(\d+(?:\.\d+)?)\s*[kK]/g)].map(
    (m) => parseFloat(m[1]) * 1_000
  )
  if (nums.length === 0) return null
  if (nums.length === 1) {
    if (/under|di bawah/i.test(norm)) return nums[0] / 2
    if (/over|di atas/i.test(norm)) return nums[0] * 1.5
    return nums[0]
  }
  return (nums[0] + nums[1]) / 2
}

function parseTimelineMonths(val: string | undefined): number | null {
  if (!val) return null
  const m = normalizeStr(val).match(/(\d+)/)
  return m ? parseInt(m[1], 10) : null
}

// FIX #1 applied: normalize before map lookup to handle en-dash variants
function parseManualHoursWeekly(val: string | undefined): number | null {
  if (!val) return null
  const norm = normalizeStr(val)
  const map: Record<string, number> = {
    'Under 10 hours/week': 5,
    '10-25 hours/week': 17,
    '25-50 hours/week': 37,
    '50-100 hours/week': 70,
    'Over 100 hours/week': 100,
  }
  // Try direct lookup first, then normalized key
  return map[val] ?? map[norm] ?? null
}

/** Per-person weekly hours on repetitive manual work: midpoints of the per-person buckets (the open top is a floor). */
const PER_PERSON_HOURS: Record<string, number> = {
  'Under 2 hours/person/week': 1,
  '2-5 hours/person/week': 3.5,
  '5-10 hours/person/week': 7.5,
  '10-20 hours/person/week': 15,
  'Over 20 hours/person/week': 25,
}

function parsePerPersonHours(val: string | undefined): number | null {
  if (!val) return null
  return PER_PERSON_HOURS[val] ?? PER_PERSON_HOURS[normalizeStr(val)] ?? null
}

/**
 * The team's total manual hours per week.
 *
 * New answers are PER PERSON and are multiplied by the team size, so the value scales with how many people
 * there are (a single team-wide bucket treated 1 person and 50 people alike). Solo = 1 person; otherwise the
 * employees-in-scope answer (bucket midpoint); when that is not given the hours are counted for ONE person and
 * the report says so. Answers saved before 2026-11-06 are a team-wide bucket and are read as before.
 */
export function resolveManualHours(
  answers: { manual_hours_per_person?: string; manual_hours_weekly?: string; company_size?: string },
  fteCountInScope: number | null,
): {
  totalWeekly: number | null
  perPerson: number | null
  people: number | null
  source: 'solo' | 'fte' | 'assumed_one' | 'team_total'
} {
  const perPerson = parsePerPersonHours(answers.manual_hours_per_person)
  if (perPerson === null) {
    const legacy = reconcileManualHoursWithFte(
      answers.manual_hours_weekly,
      parseManualHoursWeekly(answers.manual_hours_weekly),
      fteCountInScope,
    )
    return { totalWeekly: legacy, perPerson: null, people: null, source: 'team_total' }
  }
  const solo = (answers.company_size ?? '').trim() === SOLO_COMPANY_SIZE
  const people = solo ? 1 : fteCountInScope ?? 1
  const source = solo ? 'solo' : fteCountInScope !== null ? 'fte' : 'assumed_one'
  return { totalWeekly: perPerson * people, perPerson, people, source }
}

// "Over 100 hours/week" is open-ended, and 100 is its floor, not its value.
// For a large in-scope team that floor undercounts badly (100 h/week across
// 300 FTEs is 20 minutes each), so the open bucket scales with headcount at a
// conservative 2 h/FTE/week of repetitive work (5% of a 40 h week). Every
// bounded bucket is the user's own range and is left untouched.
const OPEN_BUCKET_HOURS_PER_FTE = 2
export function reconcileManualHoursWithFte(
  manualHoursAnswer: string | undefined,
  hoursWeekly: number | null,
  fteCount: number | null,
): number | null {
  if (hoursWeekly === null || fteCount === null) return hoursWeekly
  if (normalizeStr(manualHoursAnswer) !== 'Over 100 hours/week') return hoursWeekly
  return Math.max(hoursWeekly, fteCount * OPEN_BUCKET_HOURS_PER_FTE)
}

/** volume_growth_12m → % (midpoints; the open top band is floored at 100). 'Not sure'/absent → null. */
function parseVolumeGrowthPct(val: string | undefined): number | null {
  const map: Record<string, number> = {
    'No growth expected': 0,
    'Up to 25%': 12.5,
    '25-50%': 37.5,
    '50-75%': 62.5,
    '75-100%': 87.5,
    'More than 100%': 100,
    // Legacy band (live briefly on 2026-10-10, before the 25–100% range was
    // split) — kept so answers saved in that window still resolve.
    '50-100%': 75,
  }
  if (!val) return null
  return map[val] ?? map[normalizeStr(val)] ?? null
}

function parseFteCount(val: string | undefined): number | null {
  if (!val) return null
  const norm = normalizeStr(val)
  const map: Record<string, number> = {
    'Solo / Freelancer (1 person)': 1,
    '1-5 FTEs': 3,
    '6-15 FTEs': 10,
    '16-50 FTEs': 33,
    '51-200 FTEs': 125,
    'Over 200 FTEs': 300,
  }
  return map[val] ?? map[norm] ?? null
}

/** The user's own hourly cost in the report currency, or null when empty/invalid. */
export function parseHourlyCostLocal(val: unknown): number | null {
  const n = typeof val === 'number' ? val : typeof val === 'string' && val.trim() !== '' ? Number(val) : NaN
  return Number.isFinite(n) && n > 0 ? n : null
}

// ---- Currency ----

// CURRENCY_RATES + FX_AS_OF now sourced from @/lib/currencyConfig

// FIX #3: Industry-aware labor hourly rate (USD).
// 2026-08-25: keys MUST match the industry question's option strings EXACTLY
// (constants/deepDiagnosticQuestions.ts). The old map carried invented keys
// ('Finance / Banking', 'Retail / E-commerce', 'Healthcare') that match NO
// actual answer — 8 of 14 options silently fell to the $30 default, and the
// score-based Tech inference then mislabeled non-tech orgs (the Bastion
// "consultancy priced as Tech" bug). Rates: fully-loaded professional hourly
// cost, US market.
const INDUSTRY_HOURLY_RATE_USD: Record<string, number> = {
  'Technology / Software': 65,
  'E-commerce / Retail': 30,
  'Financial Services / Fintech': 60,
  'Healthcare / Medtech': 50,
  'Manufacturing': 25,
  'Food & Beverages': 25,
  'Logistics / Supply Chain': 30,
  'Education / Edtech': 35,
  'Media / Entertainment': 35,
  'Real Estate / Property': 35,
  'Professional Services / Consulting': 55,
  'Government / Public Sector': 30,
  'Non-profit / NGO': 25,
  'Other': 30,
  // Legacy keys (pre-2026-08-25 contexts may hold these strings) — kept so
  // old stored answers keep resolving instead of silently dropping to default.
  'Finance / Banking': 60,
  'Healthcare': 50,
  'Retail / E-commerce': 30,
}
const DEFAULT_HOURLY_RATE_USD = 30

function getHourlyRateUSD(industry: string | undefined): number {
  // normalizeIndustryKey maps ID-locale option strings ('Jasa Profesional /
  // Konsultasi' …) onto the EN keys above — without it, an Indonesian-language
  // submission silently loses its industry signal and falls to the $30 default.
  const key = normalizeIndustryKey(industry)
  if (!key) return DEFAULT_HOURLY_RATE_USD
  return INDUSTRY_HOURLY_RATE_USD[key] ?? DEFAULT_HOURLY_RATE_USD
}

// FIX: IDR reports must not price labour by running a US-centric industry
// rate through the market FX rate — a $65/hr Tech/Software assumption at a
// ~16,600 IDR/USD rate prices Indonesian labour at ~Rp 1,000,000/hour, ~30x
// the real Jakarta wage floor. Anchored per-country benchmarks (IDR → UMP DKI
// Jakarta, EUR → Eurostat, AED/SAR/OMR → their own national anchors) live in
// lib/currencyBands.ts — the table IS the currency→labour state machine; this
// side only applies the industry multiplier on top of the local anchor.
// UMP DKI Jakarta 2026 = Rp 5,729,876/month (Kepgub DKI Jakarta, +6.17% on
// 2025's Rp 5,396,791, effective 1 Jan 2026). Update in LABOUR_BENCHMARKS
// when a new UMP is announced (usually late November for the following year).
function getHourlyRateLocal(currencyCode: CurrencyCode, industry: string | undefined): number | null {
  const benchmark = getLabourBenchmark(currencyCode)
  if (!benchmark) return null
  const usdRate = getHourlyRateUSD(industry)
  const industryMultiplier = usdRate / DEFAULT_HOURLY_RATE_USD // e.g. Tech 65/30 ≈ 2.17x
  return Math.round(benchmark.hourlyLocal * industryMultiplier)
}

/** Human-readable disclosure of which wage benchmark backs the hourly rate — surfaced in the report so the ROI figure's assumption is visible, not just its number. */
function getRateBenchmarkLabel(currencyCode: CurrencyCode, locale: 'en' | 'id' = 'en'): string {
  const benchmark = getLabourBenchmark(currencyCode)
  if (benchmark) return locale === 'id' ? benchmark.labelId : benchmark.labelEn
  return locale === 'id' ? 'rate industri AS' : 'US industry benchmark'
}

// ---- ROI calculation ----

// ---- Required investment (what the recommended scope costs with Aivory) ----
//
// The budget question asks what the client HAS, not what the work costs.
// Treating the whole budget as spent made every generous budget read as a
// loss. The report now prices the recommended scope itself — the published
// Aivory package + plan for the team size, plus the client's own setup time
// per automation — and keeps the stated budget as the ceiling it is compared
// against. Every input is a published price or a stated assumption below.

/** Internal setup/integration hours per automation opportunity, by complexity. */
export const SETUP_HOURS_BY_COMPLEXITY: Record<RankedOpportunity['complexity'], number> = {
  low: 20,
  medium: 60,
  high: 160,
}

/** Plan by team size: ≤5 FTE Operational, 6–200 Business, >200 Enterprise (sales-priced; Business used as floor). */
export function aivoryPlanForTeam(
  fteCountInScope: number | null,
  companySize?: string | null,
): Pick<RequiredInvestment, 'plan' | 'planPriceIsFloor' | 'planMonthlyUSD' | 'planAssumed'> {
  // The plan is a RECOMMENDATION (it is not in the Financial Case figures). Solo -> Operational
  // (1 seat); more than one person -> Business (or Enterprise above 200 employees in scope).
  // See lib/planForTeam.ts for the rule and why company size, not employees in scope, is the signal.
  const { plan, assumed } = planForTeam(fteCountInScope, companySize)
  if (plan === 'enterprise') {
    return { plan, planPriceIsFloor: true, planAssumed: false, planMonthlyUSD: TIER_MONTHLY_PRICE_USD.business }
  }
  return { plan, planPriceIsFloor: false, planAssumed: assumed, planMonthlyUSD: TIER_MONTHLY_PRICE_USD[plan] }
}

export function estimateRequiredInvestment(
  opportunities: RankedOpportunity[],
  fteCountInScope: number | null,
  setupHourlyRateUSD: number,
  companySize?: string | null,
  /** The software the report recommends (lib/softwareCatalog), so the case can price it. */
  software: SoftwarePick[] = [],
): RequiredInvestment {
  const plan = aivoryPlanForTeam(fteCountInScope, companySize)
  // Training is capability-building, not an automation to set up.
  const automation = opportunities.filter((o) => !o.trainingTracks)
  const setupHours = automation.reduce((sum, o) => sum + (o.setupHours ?? SETUP_HOURS_BY_COMPLEXITY[o.complexity]), 0)
  const setupUSD = setupHours * setupHourlyRateUSD
  const planMonthsYear1 = 12 - FULLSTACK_INCLUDED_PLAN_MONTHS

  // The case prices the user's ACTUAL transformation, not an Aivory quote: their own setup effort plus the
  // software the report recommends. Only software whose list price covers a whole team (flat or free /
  // self-hosted) is priced; per-seat, per-outlet, metered, fee and quote products need a count or a vendor
  // quote the report does not have, so they are listed as not priced instead of getting an invented number.
  // Training and data preparation have no price in the catalog, so they are listed the same way.
  const softwareLines: SoftwareCostLine[] = software.map((p) => ({
    name: p.name,
    category: p.category,
    priceBasis: p.priceBasis,
    priceUSD: p.priceUSD,
    // A free tier costs nothing whatever its basis; otherwise only a price that covers a whole team is priced.
    annualUSD: p.priceBasis === 'flat' || p.priceBasis === 'self_host'
      ? p.priceUSD * 12
      : p.priceUSD === 0 && (p.priceBasis === 'per_user' || p.priceBasis === 'per_employee' || p.priceBasis === 'per_location')
        ? 0
        : null,
  }))
  const softwareAnnualUSD = softwareLines.reduce((sum, l) => sum + (l.annualUSD ?? 0), 0)
  const unpriced: UnpricedItem[] = [
    ...softwareLines.filter((l) => l.annualUSD === null).map((l) => ({ kind: 'software' as const, title: l.name, basis: l.priceBasis })),
    ...opportunities.filter((o) => o.trainingTracks).map((o) => ({ kind: 'training' as const, title: o.title })),
    ...automation.filter((o) => o.dataReadiness !== 'ready').map((o) => ({ kind: 'data_prep' as const, title: o.title })),
  ]

  return {
    ...plan,
    // Aivory's own package and plan stay on the object: they are ONE delivery option shown next to the case
    // (lib/planComparison.ts), not part of its figures.
    packageUSD: FULLSTACK_PACKAGE_PRICE_USD,
    planMonthsYear1,
    setupHours,
    setupHourlyRateUSD,
    setupUSD,
    setupOpportunities: automation.length,
    costModel: 'transformation',
    softwareLines,
    softwareAnnualUSD,
    unpriced,
    initialUSD: setupUSD + softwareAnnualUSD,
    annualRecurringUSD: softwareAnnualUSD,
  }
}

export interface ROIProjectionInternal extends ROIProjection {
  // totalAnnualSavingsUSD is already on ROIProjection (Bug 3 fix)
}

export function calculateROI(
  q: DiagnosticContext['quantitative'],
  currencyCode: CurrencyCode = 'USD',
  industry: string | undefined = undefined,
  /**
   * Phase E1.4/E2.4 — optional override for the efficiency factor, used by
   * the ROI sensitivity tornado (E1.4) and the what-if slider (E2.4) to
   * re-evaluate this exact formula at a different assumption WITHOUT
   * touching the real save-time computation. Both real call sites in this
   * file omit this argument, so they keep computing at the standard 0.75
   * exactly as before this change — zero numeric change to stored figures
   * (E-invariant 1/3 in docs/OPS-TRANSFORMATION-NARRATIVE-BRIEF.md §8).
   */
  efficiencyFactorOverride?: number,
  /**
   * The investment to appraise when known: the required investment for the
   * recommended scope. Year-1 cash goes up front (where the budget used to),
   * and its recurring cost replaces the flat 12%-of-budget running cost.
   * Omitted → the stated budget is the investment (pre-2026-10-10 behaviour).
   */
  requiredInvestment?: RequiredInvestment | null,
): ROIProjectionInternal {
  // Live FX when available (2h auto-refresh via /api/exchange-rates),
  // static snapshot otherwise.
  const rate = getRate(currencyCode)
  const missing: string[] = []

  if (q.totalManualHoursWeekly === null) missing.push('manual hours/week')
  // With a required investment the budget is only a ceiling to compare
  // against — its absence no longer blocks the financial case.
  if (q.budgetMidpointUSD === null && !requiredInvestment) missing.push('budget')
  if (q.fteCountInScope === null) missing.push('FTE count')

  const confidence: ROIProjection['confidenceLevel'] =
    missing.length === 0 ? 'high' : missing.length === 1 ? 'medium' : 'low'

  // FIX #3: Use industry-aware hourly rate.
  // Methodology fix: For solo/micro teams (1–5 FTEs), reclaimed hours are
  // opportunity cost rather than direct payroll savings, so we apply a
  // discount FACTOR to the real industry rate — NOT a flat $8/hr that throws
  // away the industry signal. The previous flat $8/hr made a Tech/Software
  // team's reclaimed time worth less than minimum wage, producing absurd
  // payback periods (e.g. 104 months) and negative 3-year ROI.
  //
  // SMALL_TEAM_RATE_FACTOR (0.5) reflects that for small teams the saved time
  // converts to opportunity value (rework, growth, billable work) at roughly
  // half the fully-loaded employment cost. A Tech team at $65/hr → $32.5/hr.
  // NOTE: applied ONLY on the US industry-table path — see the rate block
  // below; locally-anchored currencies skip it (the anchor is already a
  // market-rate professional wage, and halving it produced the US$2/hr bug).
  const SMALL_TEAM_RATE_FACTOR = 0.5
  const fteIsSmall = (q.fteCountInScope ?? 1) <= 5

  // Currency→rate state machine: currencies with a per-country labour
  // benchmark (see LABOUR_BENCHMARKS) round the LOCAL hourly figure first —
  // at Rupiah/Dirham/Riyal scale — then derive the "USD" rate backwards
  // (localRate / fxRate) so the report's displayed local number is the clean
  // one, not a rounding artifact of converting a rounded USD number through
  // the FX rate.
  //
  // 2026-08-25: the small-team 0.5 discount applies ONLY to the US
  // industry-table path. The local benchmarks are already market-rate
  // professional wages — halving them again priced a Jakarta tech
  // professional at ≈US$2/hr and produced the "Rp 9 juta/year" report class
  // of bugs. Opportunity-cost logic is already baked into the professional
  // anchor (entry-level, not fully-loaded senior cost).
  let baseHourlyRateUSD: number
  let hourlyRateUSD: number
  const localRate = getHourlyRateLocal(currencyCode, industry)
  // The flag reflects what was ACTUALLY applied — surfaced in the report's
  // methodology note, so it must never claim a discount that didn't happen.
  // A user-stated hourly cost beats any benchmark. Guard against a monthly salary typed
  // into the hourly field: outside US$0.5-200 per hour it is ignored (benchmark used).
  const statedHourlyUSD = q.hourlyCostLocal != null && rate > 0 ? q.hourlyCostLocal / rate : null
  const useStatedRate = statedHourlyUSD !== null && statedHourlyUSD >= 0.5 && statedHourlyUSD <= 200
  const smallTeamRateApplied = useStatedRate ? false : localRate !== null ? false : fteIsSmall
  if (useStatedRate) {
    baseHourlyRateUSD = statedHourlyUSD as number
    hourlyRateUSD = statedHourlyUSD as number
  } else if (localRate !== null) {
    baseHourlyRateUSD = localRate / rate
    hourlyRateUSD = localRate / rate
  } else {
    baseHourlyRateUSD = getHourlyRateUSD(industry)
    hourlyRateUSD = smallTeamRateApplied
      ? Math.round(baseHourlyRateUSD * SMALL_TEAM_RATE_FACTOR)
      : baseHourlyRateUSD
  }

  const weeklyHours = q.totalManualHoursWeekly ?? 0
  const hoursPerYear = weeklyHours * 52
  const targetAutoPct = (q.targetAutomationPct ?? 50) / 100
  const currentAutoPct = (q.currentAutomationPct ?? 20) / 100

  // FIX #4: Cap was 0.5 (50%) — should be 1.0. A user with 10% current
  // automation targeting 90% has a real 80% incremental gap, not 50%.
  const incrementalAutoPct = Math.max(0, Math.min(targetAutoPct - currentAutoPct, 1.0))
  // Target at/below current automation → nothing left to close. Every input
  // was given, so this is NOT a missing-data case: it is flagged separately
  // and the projection is suppressed (no savings → no payback/ROI/NPV)
  // instead of rendering a "high confidence" −100% scenario range.
  const noAutomationGap = q.totalManualHoursWeekly !== null && incrementalAutoPct <= 0
  const hasEnough = missing.length === 0 && !noAutomationGap

  // FIX #5: Document efficiency factor explicitly.
  // Formula: weeklyHours × 52 weeks × automation gap × 0.75 efficiency factor.
  // The 0.75 factor accounts for ramp-up time, partial automation coverage,
  // edge-case handling, and human oversight still required in automated flows.
  const EFFICIENCY_FACTOR = efficiencyFactorOverride ?? 0.75
  const hoursReclaimedPerYear = q.totalManualHoursWeekly
    ? Math.round(hoursPerYear * incrementalAutoPct * EFFICIENCY_FACTOR)
    : null

  const annualLaborSavingsUSD = hoursReclaimedPerYear && !noAutomationGap
    ? hoursReclaimedPerYear * hourlyRateUSD
    : null

  // Process savings = 20% of labor savings (operational overhead reduction)
  const annualProcessSavingsUSD = annualLaborSavingsUSD
    ? annualLaborSavingsUSD * 0.2
    : null

  const totalAnnualSavingsUSD =
    annualLaborSavingsUSD !== null && annualProcessSavingsUSD !== null
      ? annualLaborSavingsUSD + annualProcessSavingsUSD
      : null

  const statedBudgetUSD = q.budgetMidpointUSD
  const budgetUSD = requiredInvestment ? requiredInvestment.initialUSD : q.budgetMidpointUSD
  const paybackMonths =
    totalAnnualSavingsUSD && budgetUSD
      ? (budgetUSD / totalAnnualSavingsUSD) * 12
      : null

  // ── Ongoing run cost ────────────────────────────────────────────────────
  // Real programmes carry an annual run cost (licences, maintenance, support,
  // monitoring), assumed to be a fraction of the initial investment.
  //
  // 2026-08-26: rate lowered 20% → 12% and shifted to start in YEAR 2.
  // The 15–20% maintenance benchmark applies to recurring LICENCE spend, not
  // to a one-off transformation/implementation budget; charging 20% of the
  // FULL budget from day one ate ~78% of annual savings on ordinary SMB
  // profiles (net payback 18 years, NPV structurally unreachable). Year 1 is
  // charge-free because implementation/warranty cover is already inside the
  // stated budget — billing it twice in the same year double-counted.
  const ONGOING_COST_RATE = 0.12
  const ONGOING_COST_START_YEAR = 2
  const annualOngoingCostUSD = requiredInvestment
    ? requiredInvestment.annualRecurringUSD
    : budgetUSD !== null ? Math.round(budgetUSD * ONGOING_COST_RATE) : null
  const netAnnualSavingsUSD =
    totalAnnualSavingsUSD !== null && annualOngoingCostUSD !== null
      ? totalAnnualSavingsUSD - annualOngoingCostUSD
      : totalAnnualSavingsUSD

  /** Cumulative NET cash over `years`: year 1 carries no ongoing cost, years 2..N do. */
  const cumulativeNet = (annualSavings: number, ongoing: number, years: number): number =>
    annualSavings * years - ongoing * Math.max(0, years - (ONGOING_COST_START_YEAR - 1))

  // Net break-even, in years, on the same year-1-free cash profile.
  const netBreakEvenYears = (() => {
    if (!totalAnnualSavingsUSD || !budgetUSD || budgetUSD <= 0) return null
    if (totalAnnualSavingsUSD >= budgetUSD) return budgetUSD / totalAnnualSavingsUSD
    const steady = netAnnualSavingsUSD
    if (steady === null || steady <= 0) return null
    return 1 + (budgetUSD - totalAnnualSavingsUSD) / steady
  })()

  // ── Adaptive ROI horizon ────────────────────────────────────────────────
  // The window used to be a hard-coded 3 years, so any programme whose
  // break-even landed past year 3 reported a NEGATIVE ROI — arithmetically
  // true, but it read as a broken calculation rather than as "this pays back
  // in year 4". The horizon now follows the case: the first whole year after
  // break-even, plus one year of headroom so the figure isn't a fragile
  // ~+2%. Floored at 3 (healthy cases keep the familiar 3-year window, so
  // nothing regresses for them) and capped at 7 (beyond that an ROI window
  // stops being credible for an operations programme — such cases stay
  // negative on purpose, and the "why is this negative" note explains it).
  const ROI_HORIZON_MIN_YEARS = 3
  const ROI_HORIZON_MAX_YEARS = 7
  const roiHorizonYears = (() => {
    // Only a real NET break-even may extend the window. Falling back to the gross
    // payback (investment / savings, ignoring running costs) "extended" the window to
    // contain a break-even that the net case never reaches.
    const breakEven = netBreakEvenYears
    if (breakEven === null || !isFinite(breakEven) || breakEven <= 0) return ROI_HORIZON_MIN_YEARS
    return Math.max(ROI_HORIZON_MIN_YEARS, Math.min(ROI_HORIZON_MAX_YEARS, Math.ceil(breakEven) + 1))
  })()

  // Gross ROI over the horizon — before ongoing running costs.
  const rawHorizonROI =
    totalAnnualSavingsUSD && budgetUSD && budgetUSD > 0
      ? ((totalAnnualSavingsUSD * roiHorizonYears - budgetUSD) / budgetUSD) * 100
      : null
  const horizonROIPercent =
    rawHorizonROI !== null ? Math.min(rawHorizonROI, 999) : null

  const cumulativeSavingsHorizonUSD =
    totalAnnualSavingsUSD !== null ? totalAnnualSavingsUSD * roiHorizonYears : null

  // ── Capacity value (cost avoidance) ─────────────────────────────────────
  // Growth adds manual work; automation absorbs the same share of it as of
  // today's work (gap × efficiency). Only the GROWTH increment is counted —
  // today's hours are already in the savings above, so nothing is counted
  // twice — and a 50% realization discount reflects that avoided hiring only
  // materialises if the growth does (Forrester TEI studies discount freed time
  // 25–50% for the same reason). Kept off the headline tiles on purpose.
  const CAPACITY_REALIZATION = 0.5
  const growthPct = q.volumeGrowthPct ?? null
  const capacityAvoidedHoursPerYear =
    growthPct && growthPct > 0 && q.totalManualHoursWeekly && !noAutomationGap
      ? Math.round(hoursPerYear * (growthPct / 100) * incrementalAutoPct * EFFICIENCY_FACTOR * CAPACITY_REALIZATION)
      : null
  const capacityAvoidanceUSD = capacityAvoidedHoursPerYear ? capacityAvoidedHoursPerYear * hourlyRateUSD : null
  const horizonROIWithCapacityPercent =
    capacityAvoidanceUSD && totalAnnualSavingsUSD && budgetUSD && budgetUSD > 0
      ? Math.min((((totalAnnualSavingsUSD + capacityAvoidanceUSD) * roiHorizonYears - budgetUSD) / budgetUSD) * 100, 999)
      : null

  const costOfInaction90DaysUSD = totalAnnualSavingsUSD
    ? totalAnnualSavingsUSD * (90 / 365)
    : null

  // ── Net economics over the same horizon ─────────────────────────────────
  const netPaybackMonths =
    netBreakEvenYears !== null ? Math.round(netBreakEvenYears * 12 * 10) / 10 : null
  const netHorizonROIRaw =
    totalAnnualSavingsUSD !== null && annualOngoingCostUSD !== null && budgetUSD && budgetUSD > 0
      ? ((cumulativeNet(totalAnnualSavingsUSD, annualOngoingCostUSD, roiHorizonYears) - budgetUSD) / budgetUSD) * 100
      : null
  // Floor at −100%: with non-negative savings the simple ROI cannot lose more
  // than the outlay. Values below that arise only when the ongoing cost
  // exceeds annual savings (net cash-flow negative) — real information, but
  // "−109%" reads as a broken calculation; the Net Annual Savings tile and
  // the negative-case note carry that story instead.
  const netHorizonROIPercent =
    netHorizonROIRaw !== null ? Math.max(-100, Math.min(Math.round(netHorizonROIRaw), 999)) : null

  // Scenario range: vary the efficiency factor conservative..optimistic,
  // on the same horizon and the same year-1-free cost profile.
  const scenarioNetRoi = (eff: number): number | null => {
    if (!totalAnnualSavingsUSD || annualOngoingCostUSD === null || !budgetUSD || budgetUSD <= 0) return null
    const reclaimed = hoursPerYear * incrementalAutoPct * eff
    const labor = reclaimed * hourlyRateUSD
    const total = labor + labor * 0.2
    const net = cumulativeNet(total, annualOngoingCostUSD, roiHorizonYears)
    // Same −100% floor as netHorizonROIPercent above.
    return Math.max(-100, Math.min(Math.round(((net - budgetUSD) / budgetUSD) * 100), 999))
  }
  const scenarioHorizonROI = {
    low: scenarioNetRoi(0.5),
    base: netHorizonROIPercent,
    high: scenarioNetRoi(0.9),
  }

  // NPV of the horizon's net cash flows (discounted) — enterprise cash-flow
  // view. Year 1 is the full savings figure (no ongoing charge yet), years
  // 2..N are net of the annual run cost.
  const DISCOUNT_RATE = 0.10
  const npvHorizonUSD =
    totalAnnualSavingsUSD !== null && netAnnualSavingsUSD !== null && budgetUSD !== null
      ? Math.round(
          Array.from({ length: roiHorizonYears }, (_, i) => i + 1).reduce(
            (acc, t) =>
              acc +
              (t < ONGOING_COST_START_YEAR ? (totalAnnualSavingsUSD as number) : (netAnnualSavingsUSD as number)) /
                Math.pow(1 + DISCOUNT_RATE, t),
            0
          ) - budgetUSD
        )
      : null

  // NPV at the same low / high efficiency scenarios as the ROI range, on the same cash profile (year 1 carries no
  // running cost, later years do). NPV leads the financial case; ROI is the companion, because ROI is a ratio over
  // the counted investment and saturates when that investment is small.
  const scenarioNpv = (eff: number): number | null => {
    if (!totalAnnualSavingsUSD || annualOngoingCostUSD === null || !budgetUSD || budgetUSD <= 0) return null
    const labor = hoursPerYear * incrementalAutoPct * eff * hourlyRateUSD
    const total = labor + labor * 0.2
    let pv = 0
    for (let t = 1; t <= roiHorizonYears; t++) {
      pv += (t < ONGOING_COST_START_YEAR ? total : total - annualOngoingCostUSD) / Math.pow(1 + DISCOUNT_RATE, t)
    }
    return Math.round(pv - budgetUSD)
  }
  const scenarioHorizonNPV = { low: scenarioNpv(0.5), base: npvHorizonUSD, high: scenarioNpv(0.9) }
  const toLocal = (v: number | null) => (v === null ? null : v * rate)

  // Bug 3 — Audit log: always log budgetMidpointUSD alongside the ROI result
  // so the formula is auditable:
  // ((totalAnnualSavingsUSD × roiHorizonYears − investment) / investment) × 100
  if (process.env.NODE_ENV !== 'test') {
    console.log('[ROI Audit]', {
      industry: industry ?? 'unknown',
      fxAsOf: getFxAsOfLabel(),
      fxRate: rate,
      fxStaticFallback: FX_AS_OF,
      baseHourlyRateUSD,
      hourlyRateUSD,
      smallTeamRateApplied,
      efficiencyFactor: EFFICIENCY_FACTOR,
      hoursReclaimedPerYear,
      budgetMidpointUSD: budgetUSD,
      totalAnnualSavingsUSD,
      paybackMonths: paybackMonths !== null ? Math.round(paybackMonths * 10) / 10 : null,
      netBreakEvenYears: netBreakEvenYears !== null ? Math.round(netBreakEvenYears * 10) / 10 : null,
      roiHorizonYears,
      ongoingCostRate: ONGOING_COST_RATE,
      annualOngoingCostUSD,
      rawHorizonROI: rawHorizonROI !== null ? Math.round(rawHorizonROI * 10) / 10 : null,
      horizonROIPercent,
      netHorizonROIPercent,
      npvHorizonUSD,
      capped: rawHorizonROI !== null && rawHorizonROI > 999,
    })
  }

  // With a running cost in the case (recommended software), the headline Payback and ROI must already deduct it,
  // or the page shows a flattering gross ROI next to a negative net figure. The gross values stay available.
  const headlineNet = requiredInvestment?.costModel === 'transformation' && (annualOngoingCostUSD ?? 0) > 0
  const headlinePaybackMonths = headlineNet ? netPaybackMonths : paybackMonths
  const headlineROIPercent = headlineNet ? netHorizonROIPercent : horizonROIPercent
  const headlineROIWithCapacityPercent = headlineNet
    ? (capacityAvoidanceUSD && totalAnnualSavingsUSD && budgetUSD && budgetUSD > 0 && annualOngoingCostUSD !== null
        ? Math.min(((cumulativeNet(totalAnnualSavingsUSD + capacityAvoidanceUSD, annualOngoingCostUSD, roiHorizonYears) - budgetUSD) / budgetUSD) * 100, 999)
        : null)
    : horizonROIWithCapacityPercent

  return {
    // Bug 1 fix: currency-neutral field names (*Local instead of *IDR)
    annualLaborSavingsLocal: annualLaborSavingsUSD ? annualLaborSavingsUSD * rate : null,
    annualProcessSavingsLocal: annualProcessSavingsUSD ? annualProcessSavingsUSD * rate : null,
    totalAnnualSavingsLocal: totalAnnualSavingsUSD ? totalAnnualSavingsUSD * rate : null,
    costOfInaction90DaysLocal: costOfInaction90DaysUSD ? costOfInaction90DaysUSD * rate : null,
    // Bug 3 fix: expose raw USD field so formula verification never needs division
    totalAnnualSavingsUSD,
    hoursReclaimedPerYear,
    paybackMonths: headlinePaybackMonths,
    headlineBasis: headlineNet ? ('net' as const) : ('gross' as const),
    grossPaybackMonths: paybackMonths,
    grossHorizonROIPercent: horizonROIPercent,
    // Adaptive ROI window — drives every "N-Year ROI/NPV" label in the report.
    roiHorizonYears,
    netBreakEvenYears,
    horizonROIPercent: headlineROIPercent,
    cumulativeSavingsHorizonUSD,
    cumulativeSavingsHorizonLocal: cumulativeSavingsHorizonUSD !== null ? cumulativeSavingsHorizonUSD * rate : null,
    // Legacy name, same value — kept so contexts/readers written against the
    // old fixed-3-year field keep working. The window is roiHorizonYears.
    threeYearROIPercent: headlineROIPercent,
    hasEnoughDataForProjection: hasEnough,
    confidenceLevel: confidence,
    missingInputs: missing,
    noAutomationGap,
    capacityGrowthPct: growthPct,
    capacityRealizationFactor: CAPACITY_REALIZATION,
    capacityAvoidedHoursPerYear,
    capacityAvoidanceUSD,
    capacityAvoidanceLocal: capacityAvoidanceUSD !== null ? capacityAvoidanceUSD * rate : null,
    horizonROIWithCapacityPercent: headlineROIWithCapacityPercent,
    // Methodology transparency fields — expose the assumptions behind the numbers
    assumedHourlyRateUSD: hourlyRateUSD,
    assumedHourlyRateLocal: hourlyRateUSD * rate,
    assumedBudgetMidpointUSD: budgetUSD,
    assumedBudgetMidpointLocal: budgetUSD !== null ? budgetUSD * rate : null,
    investmentBasis: requiredInvestment ? 'required' : 'stated_budget',
    statedBudgetUSD,
    statedBudgetLocal: statedBudgetUSD !== null ? statedBudgetUSD * rate : null,
    requiredInvestment: requiredInvestment ?? null,
    efficiencyFactor: EFFICIENCY_FACTOR,
    smallTeamRateApplied,
    // FX transparency: the exact rate used for the *Local conversions above
    fxRateUsed: rate,
    fxAsOf: getFxAsOfLabel(),
    fxAsOfId: getFxAsOfLabel('id'),
    // Which wage benchmark backs assumedHourlyRate* — IDR uses UMP DKI
    // Jakarta, EUR uses an EU average, everything else the US industry
    // table. Surfaced so the report discloses the assumption, not just the
    // number derived from it.
    hourlyRateSource: useStatedRate ? ('user' as const) : ('benchmark' as const),
    hourlyCostRejected: q.hourlyCostLocal != null && !useStatedRate,
    rateBenchmarkLabel: getRateBenchmarkLabel(currencyCode, 'en'),
    rateBenchmarkLabelId: getRateBenchmarkLabel(currencyCode, 'id'),
    // Ongoing cost + net economics + scenario range
    // Effective running-cost rate: the flat 12% on the budget path; the
    // plan's recurring cost over the year-1 investment on the required path.
    ongoingCostRate: requiredInvestment && budgetUSD ? (annualOngoingCostUSD ?? 0) / budgetUSD : ONGOING_COST_RATE,
    ongoingCostStartYear: ONGOING_COST_START_YEAR,
    annualOngoingCostUSD,
    annualOngoingCostLocal: annualOngoingCostUSD !== null ? annualOngoingCostUSD * rate : null,
    netAnnualSavingsUSD,
    netAnnualSavingsLocal: netAnnualSavingsUSD !== null ? netAnnualSavingsUSD * rate : null,
    netPaybackMonths,
    netHorizonROIPercent,
    scenarioHorizonROI,
    scenarioHorizonNPV,
    scenarioHorizonNPVLocal: {
      low: toLocal(scenarioHorizonNPV.low),
      base: toLocal(scenarioHorizonNPV.base),
      high: toLocal(scenarioHorizonNPV.high),
    },
    discountRate: DISCOUNT_RATE,
    npvHorizonUSD,
    npvHorizonLocal: npvHorizonUSD !== null ? npvHorizonUSD * rate : null,
    // Legacy names, same values (see threeYearROIPercent above).
    netThreeYearROIPercent: netHorizonROIPercent,
    scenarioThreeYearROI: scenarioHorizonROI,
    npv3YearUSD: npvHorizonUSD,
    npv3YearLocal: npvHorizonUSD !== null ? npvHorizonUSD * rate : null,
    // Backward-compat aliases for any stored DiagnosticContext that still uses *IDR names
    annualLaborSavingsIDR: annualLaborSavingsUSD ? annualLaborSavingsUSD * rate : null,
    annualProcessSavingsIDR: annualProcessSavingsUSD ? annualProcessSavingsUSD * rate : null,
    totalAnnualSavingsIDR: totalAnnualSavingsUSD ? totalAnnualSavingsUSD * rate : null,
    costOfInaction90DaysIDR: costOfInaction90DaysUSD ? costOfInaction90DaysUSD * rate : null,
  }
}

// ============================================================================
// D2 — confidence-source signal
// ============================================================================
//
// `calculateROI` derives `confidenceLevel` purely from input COMPLETENESS
// (how many of the three required financial inputs are missing). That says
// nothing about how trustworthy the numbers themselves are: a report where
// every field is filled from gut-feel guesses should not read as 'high'
// confidence. D2 adds the `estimate_basis` intake question and folds its
// answer in here as a CEILING on the completeness-based confidence — it can
// only lower the rating, never raise it.
//
// These option strings are LOAD-BEARING (see the header of
// constants/deepDiagnosticQuestions.ts): they match the literal intake option
// text and are frozen once shipped.
export type EstimateBasis =
  | 'Rough estimate / gut feel'
  | 'Informal tracking (notes, spreadsheets)'
  | 'Formal time-tracking system'

const CONFIDENCE_ORDER: ROIProjection['confidenceLevel'][] = ['low', 'medium', 'high']
const CONFIDENCE_RANK: Record<ROIProjection['confidenceLevel'], number> = { low: 0, medium: 1, high: 2 }

/**
 * D2 blending rule (deterministic): the `estimate_basis` answer acts as a
 * CEILING/damper on `baseConfidence` (the existing inputs-completeness
 * confidence), never an amplifier:
 *   - 'Formal time-tracking system'         → neutral (keep baseConfidence)
 *   - 'Informal tracking (notes, spreadsheets)' → cap at 'medium'
 *   - 'Rough estimate / gut feel'           → cap at 'low'
 *   - absent / unknown / any other value    → neutral (keep baseConfidence)
 *
 * BACK-COMPAT INVARIANT: an absent (undefined/null/'') or unrecognized answer
 * MUST be a pure no-op, returning `baseConfidence` unchanged. Old stored
 * contexts and users who skipped this optional question therefore behave
 * EXACTLY as before D2 — no regression. This changes only the qualitative
 * confidence LABEL; no savings/ROI/payback/hours figure is touched.
 */
export function dampConfidenceByEstimateBasis(
  baseConfidence: ROIProjection['confidenceLevel'],
  estimateBasis: string | null | undefined,
): ROIProjection['confidenceLevel'] {
  const norm = normalizeStr(estimateBasis ?? undefined)
  let ceilingRank = CONFIDENCE_RANK[baseConfidence] // neutral default: no cap
  if (norm === 'Rough estimate / gut feel') ceilingRank = CONFIDENCE_RANK.low
  else if (norm === 'Informal tracking (notes, spreadsheets)') ceilingRank = CONFIDENCE_RANK.medium
  // 'Formal time-tracking system' and every unrecognized/absent value fall
  // through to the neutral default above.
  return CONFIDENCE_ORDER[Math.min(CONFIDENCE_RANK[baseConfidence], ceilingRank)]
}

// ============================================================================
// Phase E1.4/E2.4 — ROI sensitivity surface + what-if efficiency slider
// ============================================================================
//
// Both features need to re-run the EXACT `calculateROI` formula at a
// different efficiency assumption without ever mutating a stored
// `DiagnosticContext.calculations`. Rather than duplicating the math (the
// approach used for E1.2's `computeScoreDrivers`, which is a read-only
// derived pass that never touches the scorer), this slice refactors
// `calculateROI` itself to accept an optional efficiency override (see
// above) — the formula is a single pure function with no side effects
// beyond a dev-only audit `console.log`, so it was cleanly separable and
// refactoring is safer than a parallel copy (a past copy-paste split of
// shared math produced three different numbers for the same figure — see
// docs/OPS-TRANSFORMATION-NARRATIVE-BRIEF.md §2). Both real call sites
// (buildDiagnosticContext, upgradeDiagnosticContext) omit the new
// parameter, so stored figures are byte-for-byte unchanged.
//
// The two thin wrappers below are the only client-facing surface: they
// take a full DiagnosticContext (what the browser already has in memory)
// and hand back a freshly-computed ROIProjection — a NEW object, never
// written back onto `context.calculations`.

/** The only efficiency-factor bounds the product has actually defined for
 *  this formula (see `scenarioNetRoi`/`scenarioThreeYearROI` above, which
 *  already ship the 3-Year ROI scenario range at these same bounds). */
export const EFFICIENCY_SCENARIO_BOUNDS = { low: 0.5, high: 0.9 } as const

/**
 * Re-run `calculateROI` for a given DiagnosticContext at an arbitrary
 * efficiency factor. Pure/display-only: returns a brand-new ROIProjection
 * object and never mutates `context` or `context.calculations`. Used by:
 *  - the E2.4 what-if slider (client-side, per-keystroke re-render)
 *  - the E1.4 tornado chart (called at the low/high bounds)
 *  - the PDF's static sensitivity summary (lib/pdfExport.ts, server-safe
 *    since this function has no server-only dependencies)
 */
export function recomputeROIAtEfficiency(
  context: Pick<DiagnosticContext, 'quantitative' | 'currency' | 'qualitative'> & Partial<Pick<DiagnosticContext, 'calculations'>>,
  efficiencyFactor: number
): ROIProjectionInternal | null {
  // Defensive guard matching `upgradeDiagnosticContext`'s own
  // `!!context.quantitative` checks above: very old stored contexts can
  // predate the `quantitative` field entirely. calculateROI's inputs are
  // all `q.xxx === null` checks, which would throw on `q` itself being
  // undefined — never call it without quantitative present.
  if (!context.quantitative) return null
  const currencyCode = parseCurrencyCode(context.currency)
  const industry = context.qualitative?.industry
  // Same investment the stored tiles were appraised on — otherwise the slider
  // and tornado would silently switch back to the whole-budget basis.
  const required = (context as Partial<DiagnosticContext>).calculations?.requiredInvestment ?? null
  return calculateROI(context.quantitative, currencyCode, industry, efficiencyFactor, required)
}

export interface ROISensitivityLever {
  key: 'efficiencyFactor'
  label: string
  /** Business Value Created (local currency) at the lever's low bound. */
  lowValueLocal: number | null
  /** Business Value Created (local currency) at the lever's high bound. */
  highValueLocal: number | null
  /** |high − low|, used to rank/size tornado bars. */
  swingLocal: number
  lowBoundLabel: string
  highBoundLabel: string
}

/**
 * Phase E1.4 — tornado-chart data: for each lever that is ACTUALLY a
 * configurable range inside `calculateROI` (checked against the formula
 * above), compute Business Value Created at the low and high bound and
 * report the swing.
 *
 * Judgement call: `calculateROI` only defines a real low/high range for the
 * efficiency factor (0.5–0.9, the same bounds already used by
 * `scenarioThreeYearROI`). The hourly rate (`getHourlyRateUSD` — a fixed
 * per-industry lookup, only varied by the binary small-team-factor branch,
 * not a range) and the automation gap (`incrementalAutoPct` — a point value
 * derived once from the user's current/target automation answers, no
 * alternate bound defined anywhere) are NOT configurable ranges in this
 * formula today. Per the brief's explicit instruction not to invent
 * sensitivity on a dimension that is actually a fixed constant, this
 * function returns a single, honestly-grounded lever rather than fabricated
 * multi-bar comparisons. The return type is an array so a future change
 * that genuinely parameterizes hourly rate or automation gap can add a
 * lever here without changing callers.
 */
export function getROISensitivity(
  context: Pick<DiagnosticContext, 'quantitative' | 'currency' | 'qualitative'> & Partial<Pick<DiagnosticContext, 'calculations'>>,
  locale: Locale = 'en'
): ROISensitivityLever[] {
  // Contexts missing `quantitative` (very old stored reports, or contexts
  // that predate this field) have nothing to sweep — render nothing rather
  // than crash. Same rule `upgradeDiagnosticContext` already applies before
  // calling calculateROI.
  if (!context.quantitative) return []
  const low = recomputeROIAtEfficiency(context, EFFICIENCY_SCENARIO_BOUNDS.low)
  const high = recomputeROIAtEfficiency(context, EFFICIENCY_SCENARIO_BOUNDS.high)
  if (!low || !high) return []
  const lowValueLocal = low.totalAnnualSavingsLocal
  const highValueLocal = high.totalAnnualSavingsLocal
  const swingLocal =
    lowValueLocal !== null && highValueLocal !== null
      ? Math.abs(highValueLocal - lowValueLocal)
      : 0

  return [
    {
      key: 'efficiencyFactor',
      label: locale === 'id' ? 'Faktor efisiensi otomasi' : 'Automation efficiency factor',
      lowValueLocal,
      highValueLocal,
      swingLocal,
      lowBoundLabel: `${Math.round(EFFICIENCY_SCENARIO_BOUNDS.low * 100)}%`,
      highBoundLabel: `${Math.round(EFFICIENCY_SCENARIO_BOUNDS.high * 100)}%`,
    },
  ]
}

// ---- Dimension scoring ----

function scoreStrategy(a: DiagnosticAnswers): number {
  let s = 50
  if (a.quantified_goal?.includes('specific metrics')) s += 20
  else if (a.quantified_goal?.includes('not quantified')) s += 5
  if (a.kpi_tracking === 'Automated dashboards') s += 15
  else if (a.kpi_tracking === 'Manual reports') s += 5
  if (a.success_timeline === '1-3 months' || a.success_timeline === '3-6 months') s += 10
  return Math.min(100, s)
}

function scoreData(a: DiagnosticAnswers): number {
  let s = 30
  if (a.data_centralization?.includes('Fully centralized')) s += 30
  else if (a.data_centralization?.includes('Partially')) s += 15
  if (a.data_quality?.includes('High quality')) s += 25
  else if (a.data_quality?.includes('Good quality')) s += 15
  else if (a.data_quality?.includes('Moderate')) s += 5
  if (a.system_integration?.includes('Fully integrated')) s += 15
  else if (a.system_integration?.includes('Some integration')) s += 7
  // data_infrastructure is multi-pick (2026-08-25): score the HIGHEST-maturity
  // tier the user actually has, not the first match — claiming "spreadsheets
  // AND a modern platform" is a modern-platform shop with a shadow-spreadsheet
  // problem, worth the platform points.
  if (answerIncludes(a.data_infrastructure, 'Modern data platform')) s += 15
  else if (answerIncludes(a.data_infrastructure, 'warehouse') || answerIncludes(a.data_infrastructure, 'lake')) s += 10
  else if (answerIncludes(a.data_infrastructure, 'Databases')) s += 5
  // Field-level capture discipline — separate axis from data_infrastructure
  // (tech stack). A company can have a proper database and still have staff
  // scribbling on paper and texting photos before someone re-enters it.
  // Multi-pick: best signal scores up, worst signal still penalises — the
  // else-if chain below intentionally takes the FIRST matching tier in
  // best→worst order, but with multiple picks both the +10 and the −15 can
  // legitimately coexist, so apply best-tier credit and worst-tier penalty
  // independently.
  const captureBest =
    answerIncludes(a.data_capture_method, 'Directly into a digital system') ? 10
    : answerIncludes(a.data_capture_method, 'Spreadsheet, filled in manually') ? 5
    : 0
  const captureWorst =
    answerIncludes(a.data_capture_method, 'No systematic record') ? -15
    : answerIncludes(a.data_capture_method, 'photographed and sent via WhatsApp') ? -10
    : 0
  s += captureBest + captureWorst
  return Math.min(100, s)
}

function scoreProcess(a: DiagnosticAnswers): number {
  let s = 30
  if (a.process_documentation === '75-100%') s += 25
  else if (a.process_documentation === '50-75%') s += 15
  else if (a.process_documentation === '25-50%') s += 7
  if (a.workflow_standardization?.includes('Fully standardized')) s += 25
  else if (a.workflow_standardization?.includes('Mostly standardized')) s += 15
  const autoPct = parsePct(a.automation_current)
  if (autoPct !== null) s += Math.round(autoPct * 0.2)
  return Math.min(100, s)
}

function scorePeople(a: DiagnosticAnswers): number {
  let s = 30
  if (a.internal_capability?.includes('Strong AI team')) s += 35
  else if (a.internal_capability?.includes('Some AI knowledge')) s += 20
  else if (a.internal_capability?.includes('Limited')) s += 8
  if (a.change_readiness?.includes('Embracing')) s += 20
  else if (a.change_readiness?.includes('Open')) s += 12
  else if (a.change_readiness?.includes('Cautious')) s += 5
  if (a.decision_speed?.includes('Hours to days')) s += 15
  else if (a.decision_speed?.includes('Days to weeks')) s += 8
  return Math.min(100, s)
}

function scoreGovernance(a: DiagnosticAnswers): number {
  let s = 40
  if (a.leadership_alignment?.includes('Fully aligned')) s += 30
  else if (a.leadership_alignment?.includes('Supportive')) s += 18
  else if (a.leadership_alignment?.includes('Some interest')) s += 8
  if (a.risk_tolerance?.includes('High')) s += 15
  else if (a.risk_tolerance?.includes('Moderate')) s += 10
  else if (a.risk_tolerance?.includes('Low')) s += 5
  if (a.budget_allocated?.includes('specific allocation')) s += 15
  else if (a.budget_allocated?.includes('flexible')) s += 8
  return Math.min(100, s)
}

function scoreSecurity(a: DiagnosticAnswers): number {
  // Dedicated Security & Governance dimension (enterprise gate).
  let s = 30
  if (a.ai_governance?.includes('Formal AI governance')) s += 22
  else if (a.ai_governance?.includes('Informal')) s += 11
  if (a.ai_data_privacy?.includes('Formal privacy')) s += 22
  else if (a.ai_data_privacy?.includes('Basic')) s += 11
  if (Array.isArray(a.compliance_requirements) &&
      a.compliance_requirements.length > 0 &&
      !a.compliance_requirements.includes('None')) s += 10
  if (a.data_residency && !a.data_residency.includes('Not sure')) s += 6
  return Math.min(100, s)
}

export function maturityFromScore(composite: number): MaturityLevel {
  if (composite >= 80) return 'Optimising'
  if (composite >= 65) return 'Defined'
  if (composite >= 50) return 'Developing'
  if (composite >= 35) return 'Initiating'
  return 'Nascent'
}

/**
 * Single source of truth for rendering automation-gap percentages. Keeps a
 * fractional gap like 32.5% exact instead of letting each caller round it
 * differently (the report previously showed 32.5%, 33% and 38% for the same
 * underlying numbers depending on the section).
 */
export function formatGapPct(value: number, locale: 'en' | 'id' = 'en'): string {
  if (Number.isInteger(value)) return `${value}%`
  return locale === 'id' ? `${value.toFixed(1).replace('.', ',')}%` : `${value.toFixed(1)}%`
}

function calculateDimensionScores(a: DiagnosticAnswers): DimensionScores {
  const strategy = scoreStrategy(a)
  const data = scoreData(a)
  const process = scoreProcess(a)
  const people = scorePeople(a)
  const governance = scoreGovernance(a)
  // security computed below

  const security = scoreSecurity(a)

  const composite = Math.round(
    strategy * 0.2 + data * 0.2 + process * 0.15 + people * 0.15 + governance * 0.15 + security * 0.15
  )

  const dims: Record<DimensionKey, number> = { strategy, data, process, people, governance, security }
  const entries = Object.entries(dims) as [DimensionKey, number][]
  const strongest = entries.reduce((a, b) => (b[1] > a[1] ? b : a))[0]
  const weakest = entries.reduce((a, b) => (b[1] < a[1] ? b : a))[0]

  return {
    strategy, data, process, people, governance, security,
    composite,
    maturityLevel: maturityFromScore(composite),
    strongestDimension: strongest,
    weakestDimension: weakest,
  }
}

// ---- Score drivers (Phase E1.2 — traceability) ----
//
// Read-only, derived view: mirrors the branch conditions in scoreStrategy/
// scoreData/scoreProcess/scorePeople/scoreGovernance/scoreSecurity above so
// the reported points-per-answer are faithful to what those functions
// actually compute, WITHOUT calling into or altering them in any way. This
// is a deliberate duplication of the branch conditions (not a refactor of
// the scorers) so there is zero risk of this feature changing a score —
// see brief §8 E-invariant 1. If the scorer branches above ever change,
// this table must be updated in lockstep (values only, not logic style).
import type { ScoreDriverItem, ScoreDrivers } from '@/types/diagnostic'

interface DriverFactor {
  answerKey: string
  maxPoints: number
  /** Returns the points this answer actually earned + a human label, given the raw answer. */
  evaluate: (a: DiagnosticAnswers, locale: Locale) => { points: number; label: string }
}

function driverItem(f: DriverFactor, a: DiagnosticAnswers, locale: Locale): ScoreDriverItem {
  const { points, label } = f.evaluate(a, locale)
  const direction: ScoreDriverItem['direction'] = points >= f.maxPoints / 2 ? 'raised' : 'lowered'
  return { answerKey: f.answerKey, label, direction, points, maxPoints: f.maxPoints }
}

/** Picks the top N items by how far their contribution is from the factor's midpoint (most decisive first). */
function topDrivers(items: ScoreDriverItem[], n = 3): ScoreDriverItem[] {
  return [...items]
    .sort((x, y) => Math.abs(y.points - y.maxPoints / 2) - Math.abs(x.points - x.maxPoints / 2))
    .slice(0, n)
}

const STRATEGY_FACTORS: DriverFactor[] = [
  {
    answerKey: 'quantified_goal', maxPoints: 20,
    evaluate: (a, locale) => a.quantified_goal?.includes('specific metrics')
      ? { points: 20, label: locale === 'id' ? 'Tujuan terkait dengan metrik spesifik yang terlacak' : 'Objectives are tied to specific, tracked metrics' }
      : a.quantified_goal?.includes('not quantified')
        ? { points: 5, label: locale === 'id' ? 'Tujuan telah ditetapkan namun belum terukur' : 'Objectives are set but not quantified' }
        : { points: 0, label: locale === 'id' ? 'Belum ada tujuan terukur yang ditetapkan' : 'No quantified objective defined yet' },
  },
  {
    answerKey: 'kpi_tracking', maxPoints: 15,
    evaluate: (a, locale) => a.kpi_tracking === 'Automated dashboards'
      ? { points: 15, label: locale === 'id' ? 'KPI dilacak melalui dashboard otomatis' : 'KPIs are tracked via automated dashboards' }
      : a.kpi_tracking === 'Manual reports'
        ? { points: 5, label: locale === 'id' ? 'KPI dilacak melalui laporan manual' : 'KPIs are tracked via manual reports' }
        : { points: 0, label: locale === 'id' ? 'KPI tidak dilacak secara sistematis' : 'KPIs are not tracked systematically' },
  },
  {
    answerKey: 'success_timeline', maxPoints: 10,
    evaluate: (a, locale) => (a.success_timeline === '1-3 months' || a.success_timeline === '3-6 months')
      ? { points: 10, label: locale === 'id' ? 'Jangka waktu keberhasilan yang realistis (1–6 bulan) telah ditetapkan' : 'A realistic 1–6 month success timeline is set' }
      : { points: 0, label: locale === 'id' ? 'Jangka waktu keberhasilan panjang atau tidak ditentukan' : 'Success timeline is long or open-ended' },
  },
]

const DATA_FACTORS: DriverFactor[] = [
  {
    answerKey: 'data_centralization', maxPoints: 30,
    evaluate: (a, locale) => a.data_centralization?.includes('Fully centralized')
      ? { points: 30, label: locale === 'id' ? 'Data sepenuhnya terpusat dalam warehouse/lake' : 'Data is fully centralised in a warehouse/lake' }
      : a.data_centralization?.includes('Partially')
        ? { points: 15, label: locale === 'id' ? 'Data hanya sebagian terpusat' : 'Data is only partially centralised' }
        : { points: 0, label: locale === 'id' ? 'Data tersebar (silo) atau tidak terpusat' : 'Data is siloed or not centralised' },
  },
  {
    answerKey: 'data_quality', maxPoints: 25,
    evaluate: (a, locale) => a.data_quality?.includes('High quality')
      ? { points: 25, label: locale === 'id' ? 'Kualitas data tinggi, bersih, dan konsisten' : 'Data quality is high, clean, and consistent' }
      : a.data_quality?.includes('Good quality')
        ? { points: 15, label: locale === 'id' ? 'Kualitas data baik dengan sedikit masalah' : 'Data quality is good with minor issues' }
        : a.data_quality?.includes('Moderate')
          ? { points: 5, label: locale === 'id' ? 'Kualitas data sedang dan perlu dibersihkan' : 'Data quality is moderate and needs cleanup' }
          : { points: 0, label: locale === 'id' ? 'Kualitas data memiliki masalah signifikan' : 'Data quality has significant issues' },
  },
  {
    answerKey: 'system_integration', maxPoints: 15,
    evaluate: (a, locale) => a.system_integration?.includes('Fully integrated')
      ? { points: 15, label: locale === 'id' ? 'Sistem terintegrasi penuh dengan API dan otomasi' : 'Systems are fully integrated with APIs and automation' }
      : a.system_integration?.includes('Some integration')
        ? { points: 7, label: locale === 'id' ? 'Ada sebagian integrasi antar sistem utama' : 'Some integration exists between key systems' }
        : { points: 0, label: locale === 'id' ? 'Sistem terputus atau tidak terintegrasi' : 'Systems are disconnected or not integrated' },
  },
  {
    answerKey: 'data_infrastructure', maxPoints: 15,
    evaluate: (a, locale) => answerIncludes(a.data_infrastructure, 'Modern data platform')
      ? { points: 15, label: locale === 'id' ? 'Platform data modern (streaming, katalog, tata kelola) telah tersedia' : 'A modern data platform (streaming, catalog, governance) is in place' }
      : (answerIncludes(a.data_infrastructure, 'warehouse') || answerIncludes(a.data_infrastructure, 'lake'))
        ? { points: 10, label: locale === 'id' ? 'Data warehouse atau data lake telah tersedia' : 'A data warehouse or data lake is in place' }
        : answerIncludes(a.data_infrastructure, 'Databases')
          ? { points: 5, label: locale === 'id' ? 'Data berada dalam basis data tanpa warehouse/lake' : 'Data lives in databases without a warehouse/lake' }
          : { points: 0, label: locale === 'id' ? 'Infrastruktur data berupa spreadsheet/berkas manual' : 'Data infrastructure is spreadsheets/manual files' },
  },
]

const PROCESS_FACTORS: DriverFactor[] = [
  {
    answerKey: 'process_documentation', maxPoints: 25,
    evaluate: (a, locale) => a.process_documentation === '75-100%'
      ? { points: 25, label: locale === 'id' ? '75–100% proses utama telah terdokumentasi' : '75–100% of key processes are documented' }
      : a.process_documentation === '50-75%'
        ? { points: 15, label: locale === 'id' ? '50–75% proses utama telah terdokumentasi' : '50–75% of key processes are documented' }
        : a.process_documentation === '25-50%'
          ? { points: 7, label: locale === 'id' ? '25–50% proses utama telah terdokumentasi' : '25–50% of key processes are documented' }
          : { points: 0, label: locale === 'id' ? 'Di bawah 25% proses utama yang terdokumentasi' : 'Under 25% of key processes are documented' },
  },
  {
    answerKey: 'workflow_standardization', maxPoints: 25,
    evaluate: (a, locale) => a.workflow_standardization?.includes('Fully standardized')
      ? { points: 25, label: locale === 'id' ? 'Alur kerja sepenuhnya terstandardisasi dengan prosedur yang jelas' : 'Workflows are fully standardised with clear procedures' }
      : a.workflow_standardization?.includes('Mostly standardized')
        ? { points: 15, label: locale === 'id' ? 'Alur kerja sebagian besar terstandardisasi dengan sedikit variasi' : 'Workflows are mostly standardised with some variation' }
        : { points: 0, label: locale === 'id' ? 'Alur kerja sebagian besar bersifat ad-hoc' : 'Workflows are largely ad-hoc' },
  },
  {
    answerKey: 'automation_current', maxPoints: 20,
    evaluate: (a, locale) => {
      const pct = parsePct(a.automation_current)
      const points = pct !== null ? Math.round(pct * 0.2) : 0
      return {
        points,
        label: pct !== null
          ? (locale === 'id' ? `Otomasi saat ini mencakup ${formatGapPct(pct, locale)} dari proses` : `Automation currently covers ${formatGapPct(pct, locale)} of processes`)
          : (locale === 'id' ? 'Cakupan otomasi saat ini tidak dilaporkan' : 'Current automation coverage was not reported'),
      }
    },
  },
]

const PEOPLE_FACTORS: DriverFactor[] = [
  {
    answerKey: 'internal_capability', maxPoints: 35,
    evaluate: (a, locale) => a.internal_capability?.includes('Strong AI team')
      ? { points: 35, label: locale === 'id' ? 'Tim AI yang kuat dan berpengalaman telah tersedia' : 'A strong, experienced AI team is in place' }
      : a.internal_capability?.includes('Some AI knowledge')
        ? { points: 20, label: locale === 'id' ? 'Ada sedikit pengetahuan AI namun masih perlu bimbingan' : 'Some AI knowledge exists but needs guidance' }
        : a.internal_capability?.includes('Limited')
          ? { points: 8, label: locale === 'id' ? 'Kemampuan teknis untuk AI masih terbatas' : 'Technical skills for AI are limited' }
          : { points: 0, label: locale === 'id' ? 'Tidak ada tim teknis internal' : 'There is no internal technical team' },
  },
  {
    answerKey: 'change_readiness', maxPoints: 20,
    evaluate: (a, locale) => a.change_readiness?.includes('Embracing')
      ? { points: 20, label: locale === 'id' ? 'Organisasi secara aktif menyambut perubahan' : 'The organisation is actively embracing change' }
      : a.change_readiness?.includes('Open')
        ? { points: 12, label: locale === 'id' ? 'Organisasi terbuka terhadap perubahan dengan perencanaan yang tepat' : 'The organisation is open to change with proper planning' }
        : a.change_readiness?.includes('Cautious')
          ? { points: 5, label: locale === 'id' ? 'Organisasi berhati-hati terhadap perubahan' : 'The organisation is cautious about change' }
          : { points: 0, label: locale === 'id' ? 'Organisasi menolak perubahan' : 'The organisation is resistant to change' },
  },
  {
    answerKey: 'decision_speed', maxPoints: 15,
    evaluate: (a, locale) => a.decision_speed?.includes('Hours to days')
      ? { points: 15, label: locale === 'id' ? 'Keputusan atas inisiatif baru diambil dalam hitungan jam hingga hari' : 'Decisions on new initiatives happen in hours to days' }
      : a.decision_speed?.includes('Days to weeks')
        ? { points: 8, label: locale === 'id' ? 'Keputusan atas inisiatif baru membutuhkan waktu hari hingga minggu' : 'Decisions on new initiatives take days to weeks' }
        : { points: 0, label: locale === 'id' ? 'Keputusan atas inisiatif baru membutuhkan waktu minggu atau lebih lama' : 'Decisions on new initiatives take weeks or longer' },
  },
]

const GOVERNANCE_FACTORS: DriverFactor[] = [
  {
    answerKey: 'leadership_alignment', maxPoints: 30,
    evaluate: (a, locale) => a.leadership_alignment?.includes('Fully aligned')
      ? { points: 30, label: locale === 'id' ? 'Executive sepenuhnya selaras dan menjadi penggerak utama' : 'Leadership is fully aligned and championing this' }
      : a.leadership_alignment?.includes('Supportive')
        ? { points: 18, label: locale === 'id' ? 'Executive mendukung namun tetap berhati-hati' : 'Leadership is supportive but cautious' }
        : a.leadership_alignment?.includes('Some interest')
          ? { points: 8, label: locale === 'id' ? 'Executive memiliki sedikit ketertarikan namun masih perlu diyakinkan' : 'Leadership has some interest but needs convincing' }
          : { points: 0, label: locale === 'id' ? 'Executive tidak menunjukkan keselarasan atau ketertarikan' : 'Leadership shows no alignment or interest' },
  },
  {
    answerKey: 'risk_tolerance', maxPoints: 15,
    evaluate: (a, locale) => a.risk_tolerance?.includes('High')
      ? { points: 15, label: locale === 'id' ? 'Organisasi memiliki toleransi risiko tinggi untuk proyek AI' : 'The organisation has high risk tolerance for AI projects' }
      : a.risk_tolerance?.includes('Moderate')
        ? { points: 10, label: locale === 'id' ? 'Organisasi memiliki toleransi risiko sedang dan seimbang' : 'The organisation has a moderate, balanced risk tolerance' }
        : a.risk_tolerance?.includes('Low') && !a.risk_tolerance?.includes('Very low')
          ? { points: 5, label: locale === 'id' ? 'Organisasi lebih memilih solusi berisiko rendah yang telah terbukti' : 'The organisation prefers proven, low-risk solutions' }
          : { points: 0, label: locale === 'id' ? 'Organisasi sangat menghindari risiko' : 'The organisation is extremely risk-averse' },
  },
  {
    answerKey: 'budget_allocated', maxPoints: 15,
    evaluate: (a, locale) => a.budget_allocated?.includes('specific allocation')
      ? { points: 15, label: locale === 'id' ? 'Anggaran khusus dengan alokasi spesifik telah tersedia' : 'A dedicated budget with specific allocation exists' }
      : a.budget_allocated?.includes('flexible')
        ? { points: 8, label: locale === 'id' ? 'Anggaran yang fleksibel/eksploratif telah tersedia' : 'A flexible/exploratory budget exists' }
        : { points: 0, label: locale === 'id' ? 'Belum ada anggaran khusus yang dialokasikan' : 'No dedicated budget has been allocated' },
  },
]

const SECURITY_FACTORS: DriverFactor[] = [
  {
    answerKey: 'ai_governance', maxPoints: 22,
    evaluate: (a, locale) => a.ai_governance?.includes('Formal AI governance')
      ? { points: 22, label: locale === 'id' ? 'Tata kelola dan pengawasan AI formal telah tersedia' : 'Formal AI governance and oversight is in place' }
      : a.ai_governance?.includes('Informal')
        ? { points: 11, label: locale === 'id' ? 'Pengawasan AI ada namun bersifat informal/ad-hoc' : 'AI oversight exists but is informal/ad-hoc' }
        : { points: 0, label: locale === 'id' ? 'Belum ada proses tata kelola AI' : 'No AI governance process exists' },
  },
  {
    answerKey: 'ai_data_privacy', maxPoints: 22,
    evaluate: (a, locale) => a.ai_data_privacy?.includes('Formal privacy')
      ? { points: 22, label: locale === 'id' ? 'Kebijakan privasi data AI formal dengan kontrol telah tersedia' : 'A formal AI data privacy policy with controls is in place' }
      : a.ai_data_privacy?.includes('Basic')
        ? { points: 11, label: locale === 'id' ? 'Kebijakan privasi data AI dasar telah tersedia' : 'A basic AI data privacy policy exists' }
        : { points: 0, label: locale === 'id' ? 'Belum ada kebijakan privasi data AI formal' : 'No formal AI data privacy policy exists' },
  },
  {
    answerKey: 'compliance_requirements', maxPoints: 10,
    evaluate: (a, locale) => Array.isArray(a.compliance_requirements) &&
      a.compliance_requirements.length > 0 &&
      !a.compliance_requirements.includes('None')
      ? { points: 10, label: locale === 'id' ? `Persyaratan compliance dilacak (${a.compliance_requirements.join(', ')})` : `Compliance requirements are tracked (${a.compliance_requirements.join(', ')})` }
      : { points: 0, label: locale === 'id' ? 'Tidak ada persyaratan compliance yang tercatat' : 'No compliance requirements were captured' },
  },
  {
    answerKey: 'data_residency', maxPoints: 6,
    evaluate: (a, locale) => a.data_residency && !a.data_residency.includes('Not sure')
      ? { points: 6, label: locale === 'id' ? 'Persyaratan residensi data telah ditentukan' : 'Data residency requirements are defined' }
      : { points: 0, label: locale === 'id' ? 'Persyaratan residensi data belum ditentukan' : 'Data residency requirements are undefined' },
  },
]

const DIMENSION_DRIVER_FACTORS: Record<DimensionKey, DriverFactor[]> = {
  strategy: STRATEGY_FACTORS,
  data: DATA_FACTORS,
  process: PROCESS_FACTORS,
  people: PEOPLE_FACTORS,
  governance: GOVERNANCE_FACTORS,
  security: SECURITY_FACTORS,
}

/**
 * Computes the 2–3 answers that most raised/lowered each dimension. Pure,
 * read-only derived pass over the same raw answers the scorer functions
 * consume above — never calls scoreStrategy/scoreData/etc. and never
 * touches `scores`, weights, or thresholds. Safe to call from
 * buildDiagnosticContext as an additive field only (E-invariant 1/4).
 */
export function computeScoreDrivers(a: DiagnosticAnswers, locale: Locale = 'en'): ScoreDrivers {
  const result = {} as ScoreDrivers
  for (const [dim, factors] of Object.entries(DIMENSION_DRIVER_FACTORS) as [DimensionKey, DriverFactor[]][]) {
    const items = factors.map((f) => driverItem(f, a, locale))
    result[dim] = topDrivers(items, 3)
  }
  return result
}

// ---- Opportunity ranking ----

function classifyQuadrant(impact: number, effort: number): OpportunityQuadrant {
  const highImpact = impact >= 5.5
  const lowEffort = effort < 5.5
  if (highImpact && lowEffort) return 'quick_win'
  if (highImpact && !lowEffort) return 'major_project'
  if (!highImpact && lowEffort) return 'fill_in'
  return 'thankless_task'
}

interface OppCandidate {
  id: string
  title: string   // FIX #6: was `name` — renamed to match RankedOpportunity.title
  titleId: string
  impact: number
  effort: number
  timeToValueWeeks: number
  prerequisites: string[]
  prerequisitesId: string[]
  trigger: (a: DiagnosticAnswers) => boolean
  dataScoreKey: 'data' | 'process'
}

// FIX #7: Normalize priority_areas comparison to handle '&' vs 'and' variants
// and case differences so trigger matching is robust across form value formats.
function hasPriorityArea(a: DiagnosticAnswers, keyword: string): boolean {
  if (!Array.isArray(a.priority_areas)) return false
  const kw = keyword.toLowerCase().replace(/&/g, 'and')
  return a.priority_areas.some(
    (area: string) => area.toLowerCase().replace(/&/g, 'and').includes(kw)
  )
}

const OPP_CANDIDATES: OppCandidate[] = [
  {
    id: 'opp-cs-automation',
    title: 'CS Ticket Automation',  // FIX #6
    titleId: 'Otomasi Tiket Layanan Pelanggan',
    impact: 9, effort: 5, timeToValueWeeks: 8,
    prerequisites: [],
    prerequisitesId: [],
    dataScoreKey: 'data',
    trigger: (a) =>
      hasPriorityArea(a, 'customer service') ||
      !!a.pain_points?.toLowerCase().includes('ticket') ||
      !!a.pain_points?.toLowerCase().includes('support'),
  },
  {
    id: 'opp-process-automation',
    title: 'Process Automation',   // FIX #6
    titleId: 'Otomasi Proses',
    impact: 8, effort: 5, timeToValueWeeks: 8,
    prerequisites: [],
    prerequisitesId: [],
    dataScoreKey: 'process',
    trigger: (a) =>
      hasPriorityArea(a, 'operations') ||
      !!a.manual_processes?.toLowerCase().includes('process'),
  },
  {
    id: 'opp-reporting',
    title: 'Automated Reporting',  // FIX #6
    titleId: 'Pelaporan Otomatis',
    impact: 7, effort: 4, timeToValueWeeks: 5,
    prerequisites: [],
    prerequisitesId: [],
    dataScoreKey: 'data',
    trigger: (a) =>
      hasPriorityArea(a, 'data analysis') ||
      hasPriorityArea(a, 'reporting') ||
      !!a.manual_processes?.toLowerCase().includes('report'),
  },
  {
    id: 'opp-sales-intelligence',
    title: 'Sales Intelligence',   // FIX #6
    titleId: 'Intelijen Penjualan',
    impact: 7, effort: 6, timeToValueWeeks: 10,
    prerequisites: ['CRM integration'],
    prerequisitesId: ['Integrasi CRM'],
    dataScoreKey: 'data',
    trigger: (a) => hasPriorityArea(a, 'sales'),
  },
  {
    id: 'opp-cross-reporting',
    title: 'Cross-system Reporting',  // FIX #6
    titleId: 'Pelaporan Lintas Sistem',
    impact: 6, effort: 5, timeToValueWeeks: 5,
    prerequisites: [],
    prerequisitesId: [],
    dataScoreKey: 'data',
    trigger: () => true,
  },
  {
    id: 'opp-training',
    title: 'Team & Leadership AI Capability Building',
    titleId: 'Peningkatan Kapabilitas AI untuk Tim & Executive',
    impact: 6, effort: 3, timeToValueWeeks: 4,
    prerequisites: [],
    prerequisitesId: [],
    dataScoreKey: 'process',
    // Broad, targeted trigger: any one of messy field-level data capture, thin
    // process documentation, lukewarm leadership buy-in, change resistance, or
    // no AI governance signals a people/skills gap, not just a tooling gap —
    // the automation opportunities above will underperform without it.
    trigger: (a) =>
      answerIncludes(a.data_capture_method, 'photographed and sent via WhatsApp') ||
      answerIncludes(a.data_capture_method, 'No systematic record') ||
      a.process_documentation === '0-25%' ||
      a.leadership_alignment?.includes('needs convincing') ||
      a.leadership_alignment?.includes('No alignment') ||
      a.change_readiness?.includes('Resistant') ||
      a.ai_governance === 'No AI governance',
  },
]

// Maps an automation opportunity to the specific Aivory agent product that
// delivers it — from app/agents/page.tsx's AGENTS catalog (5 agents:
// Autonomous, Ticket Ops, Leads Qualifier, Finance & Invoice Ops, Office
// Assistant). Keeps report copy ("deploy X") naming an actual product instead
// of a generic "launch your first agent" — and gives the training track
// builder below something concrete to onboard people onto. Agent product
// names are proper nouns and stay in English in Indonesian copy too, same as
// "Aivory™" / "Transformation Blueprint" elsewhere in the report.
// description/integrations adapted from the real product copy in
// app/agents/page.tsx's AGENTS catalog — this is what actually gets
// deployed, so the report should say what it does and what it plugs into
// instead of naming it and leaving "does what, connects to what" unanswered.
const AGENT_BY_OPP: Record<string, {
  title: string
  description: string
  descriptionId: string
  integrations: string[]
}> = {
  'opp-cs-automation': {
    title: 'Ticket Ops Agent',
    description: 'Triages inbound support tickets 24/7 across your channels and hands your team everything they need to resolve them fast.',
    descriptionId: 'Men-triase tiket dukungan yang masuk 24/7 di semua kanal Anda dan menyiapkan semua yang dibutuhkan tim untuk menyelesaikannya dengan cepat.',
    integrations: ['WhatsApp', 'Telegram', 'Slack', 'Helpdesk/CRM'],
  },
  'opp-sales-intelligence': {
    title: 'Leads Qualifier Agent',
    description: 'Filters inbound leads with the BANT framework and automatically routes qualified leads to your sales team.',
    descriptionId: 'Menyaring leads yang masuk dengan kerangka BANT dan otomatis merutekan leads yang memenuhi syarat ke tim sales Anda.',
    integrations: ['CRM', 'WhatsApp', 'Web forms'],
  },
  'opp-process-automation': {
    title: 'Generalist Agent',
    description: 'Runs inside your communication hubs to triage requests, execute the workflow steps for this process, and update your CRM/ERP records automatically.',
    descriptionId: 'Berjalan di dalam kanal komunikasi Anda untuk men-triase permintaan, menjalankan langkah-langkah workflow proses ini, dan memperbarui data CRM/ERP secara otomatis.',
    integrations: ['CRM/ERP', 'Aivory Workflow Builder', 'Slack / Telegram / WhatsApp'],
  },
  'opp-reporting': {
    title: 'Generalist Agent',
    description: 'Pulls data from your existing systems on a schedule and assembles the report automatically, so no one copies numbers by hand.',
    descriptionId: 'Mengambil data dari sistem yang sudah ada sesuai jadwal dan menyusun laporan secara otomatis, jadi tidak ada lagi salin-tempel angka manual.',
    integrations: ['Spreadsheets', 'CRM/ERP', 'Dashboards'],
  },
  'opp-cross-reporting': {
    title: 'Generalist Agent',
    description: 'Connects to each of your separate systems and reconciles their data into one unified report automatically.',
    descriptionId: 'Terhubung ke setiap sistem terpisah Anda dan merekonsiliasi datanya menjadi satu laporan terpadu secara otomatis.',
    integrations: ['Multiple systems (CRM, ERP, spreadsheets)', 'Dashboards'],
  },
}

function buildRecommendedAgent(
  oppId: string,
  locale: Locale,
): { title: string; description: string; integrations: string[] } | null {
  const agent = AGENT_BY_OPP[oppId]
  if (!agent) return null
  return {
    title: agent.title,
    description: locale === 'id' ? agent.descriptionId : agent.description,
    integrations: agent.integrations,
  }
}

// Builds the capability-building opportunity's training tracks from the
// SPECIFIC signals this diagnosis tripped, rather than a fixed generic list —
// e.g. poor data quality pulls in a data-management + "what an Aivory agent
// can do with clean data" track, not just "data-capture discipline". Also
// names the actual Aivory agent tied to the top automation opportunity, so
// the report doubles as a concrete product recommendation.
function buildTrainingTracks(
  a: DiagnosticAnswers,
  topAutomationOpp: RankedOpportunity | null,
  locale: Locale,
): OpportunityTrainingTrack[] {
  const id = locale === 'id'
  const tracks: OpportunityTrainingTrack[] = []

  const messyCapture =
    answerIncludes(a.data_capture_method, 'photographed and sent via WhatsApp') ||
    answerIncludes(a.data_capture_method, 'No systematic record')
  const poorDataQuality = !!a.data_quality?.includes('Moderate') || !!a.data_quality?.includes('Poor')
  if (messyCapture || poorDataQuality) {
    tracks.push(id ? {
      headline: 'Dasar manajemen & kerapihan data',
      audience: 'Staff Operasional',
      topics: [
        'Disiplin pencatatan data digital di titik kerja',
        "Pengenalan Agentic AI untuk manajemen data/ERP, bagaimana Generalist Agent Aivory menjaga data tetap rapi & tersinkron otomatis",
      ],
      tools: ['Google Forms / Sheets', 'Generalist Agent Aivory'],
    } : {
      headline: 'Data management & hygiene fundamentals',
      audience: 'Operations Staff',
      topics: [
        'Digital data-capture discipline at the point of work',
        "Introduction to Agentic AI for data/ERP management, how Aivory's Generalist Agent keeps records clean and synced automatically",
      ],
      tools: ['Google Forms / Sheets', "Aivory's Generalist Agent"],
    })
  }

  const lowProcessDocs =
    a.process_documentation === '0-25%' ||
    !!a.workflow_standardization?.includes('mostly ad-hoc') ||
    !!a.workflow_standardization?.includes('Completely ad-hoc')
  if (lowProcessDocs) {
    tracks.push(id ? {
      headline: 'Dokumentasi proses & SOP',
      audience: 'Manajemen Menengah',
      topics: ['Membaca & menindaklanjuti dashboard otomasi/KPI'],
      tools: ['Notion / Airtable', 'Aivory Workflow Builder'],
    } : {
      headline: 'Process documentation & SOPs',
      audience: 'Middle Management',
      topics: ['Reading & acting on automation/KPI dashboards'],
      tools: ['Notion / Airtable', 'Aivory Workflow Builder'],
    })
  }

  if (topAutomationOpp) {
    const agent = topAutomationOpp.recommendedAgent
    if (agent) {
      tracks.push(id ? {
        headline: topAutomationOpp.title,
        audience: 'Tim Implementasi',
        topics: [
          `Onboarding langsung: bagaimana ${agent.title} Aivory menjalankan alur kerja ini`,
          'Menentukan aturan eskalasi & titik hand-off ke manusia',
        ],
        tools: [`${agent.title} Aivory`],
      } : {
        headline: topAutomationOpp.title,
        audience: 'Implementation Team',
        topics: [
          `Hands-on onboarding: how Aivory's ${agent.title} runs this workflow`,
          'Setting escalation rules and human hand-off points',
        ],
        tools: [`Aivory's ${agent.title}`],
      })
    }
  }

  const weakGovernance =
    !!a.leadership_alignment?.includes('needs convincing') ||
    !!a.leadership_alignment?.includes('No alignment') ||
    a.ai_governance === 'No AI governance'
  if (weakGovernance) {
    tracks.push(id ? {
      headline: 'Dasar tata kelola AI',
      audience: 'Executive',
      topics: ['Evaluasi ROI inisiatif AI'],
      tools: ['Aivory Bastion'],
    } : {
      headline: 'AI governance basics',
      audience: 'Executive',
      topics: ['Evaluating AI initiative ROI'],
      tools: ['Aivory Bastion'],
    })
  }

  return tracks
}

function rankOpportunities(
  a: DiagnosticAnswers,
  scores: DimensionScores,
  currencyCode: CurrencyCode = 'USD',
  totalAnnualSavingsUSD: number | null = null,
  locale: Locale = 'en',
): RankedOpportunity[] {
  const dataReadiness = (score: number): RankedOpportunity['dataReadiness'] =>
    score >= 70 ? 'ready' : score >= 45 ? 'needs_prep' : 'not_ready'

  const complexity = (effort: number): RankedOpportunity['complexity'] =>
    effort <= 3 ? 'low' : effort <= 6 ? 'medium' : 'high'

  let triggered = OPP_CANDIDATES.filter(c => c.trigger(a))

  const hasSpecificReporting = triggered.some(c => c.id === 'opp-reporting')
  if (hasSpecificReporting) {
    triggered = triggered.filter(c => c.id !== 'opp-cross-reporting')
  }

  // Use proportional weighting based on actual impact scores. Training is
  // a capability investment, not a $/yr automation saving — excluded from
  // the pool so it doesn't dilute the other opportunities' dollar shares.
  const totalImpact = triggered
    .filter(c => c.id !== 'opp-training')
    .reduce((sum, c) => sum + c.impact, 0)
  const rate = getRate(currencyCode)

  const byImpactThenEffort = (oppA: RankedOpportunity, oppB: RankedOpportunity) =>
    (oppB.impact - oppA.impact) || (oppA.effort - oppB.effort)

  const buildOpp = (c: OppCandidate): RankedOpportunity => {
    let projectedROINote: string
    let estimatedSavingsLocal: number | null = null // FIX #8: numeric field per-opportunity

    if (totalAnnualSavingsUSD && totalAnnualSavingsUSD > 0 && totalImpact > 0) {
      const weight = c.impact / totalImpact
      const oppSavingsUSD = totalAnnualSavingsUSD * weight
      estimatedSavingsLocal = oppSavingsUSD * rate
      projectedROINote = locale === 'id'
        // Same live FX rate as estimatedSavingsLocal and every tile (formatCurrency
        // used the static snapshot rate, so this note disagreed with the cards).
        ? `Estimasi penghematan ${formatLocalAmount(estimatedSavingsLocal, currencyCode, 'id')}/tahun pada target otomasi`
        : `Est. ${formatLocalAmount(estimatedSavingsLocal, currencyCode, 'en')}/yr savings at target automation`
    } else if (c.id === 'opp-sales-intelligence') {
      projectedROINote = locale === 'id' ? 'Estimasi peningkatan pipeline 15-25%' : 'Est. 15-25% pipeline improvement'
    } else {
      projectedROINote = locale === 'id' ? 'Estimasi penghematan membutuhkan data anggaran & jam kerja' : 'Savings estimate requires budget & hours data'
    }

    const relevantScore = c.dataScoreKey === 'process' ? scores.process : scores.data

    return {
      id: c.id,
      title: locale === 'id' ? c.titleId : c.title,   // FIX #6: was `name`
      impact: c.impact,                        // FIX #6: was `impactScore`
      effort: c.effort,                        // FIX #6: was `effortScore`
      complexity: complexity(c.effort),        // FIX #6: was `errorComplexity`
      quadrant: classifyQuadrant(c.impact, c.effort),
      timeToValueWeeks: c.timeToValueWeeks,
      projectedROINote,
      estimatedSavingsLocal: estimatedSavingsLocal, // currency-neutral savings for OpportunityCard
      estimatedSavingsIDR: estimatedSavingsLocal, // @deprecated backward compat alias
      prerequisites: locale === 'id' ? c.prerequisitesId : c.prerequisites,
      dataReadiness: dataReadiness(relevantScore),
      recommendedAgent: buildRecommendedAgent(c.id, locale),
    }
  }

  // Automation opportunities are built and ranked first so the training
  // opportunity's tracks can name the actual top opportunity/agent — the
  // "hands-on onboarding" track below reads "the top opportunity" only once
  // this ranking exists.
  const automationOpps = triggered
    .filter(c => c.id !== 'opp-training')
    .map(buildOpp)
    .sort(byImpactThenEffort)

  const opps = [...automationOpps]
  const trainingCandidate = triggered.find(c => c.id === 'opp-training')
  if (trainingCandidate) {
    opps.push({
      ...buildOpp(trainingCandidate),
      // Capability investment, not a direct $/yr saving — overrides buildOpp's
      // generic ROI note regardless of whether a budget was supplied.
      estimatedSavingsLocal: null,
      estimatedSavingsIDR: null,
      projectedROINote: locale === 'id'
        ? 'Investasi kapabilitas, bukan penghematan langsung, tapi prasyarat agar opportunity otomasi lain di atas benar-benar berhasil'
        : 'Capability investment, not a direct cost saving, but a prerequisite for the automation opportunities above to actually land',
      trainingTracks: buildTrainingTracks(a, automationOpps[0] ?? null, locale),
    })
  }

  // FIX #9: Rename sort params to oppA/oppB to avoid shadowing outer `a: DiagnosticAnswers`
  return opps.sort(byImpactThenEffort)
}

// ---- Risk classification ----

function classifyRisks(a: DiagnosticAnswers, scores: DimensionScores, locale: Locale = 'en'): RiskFlag[] {
  const risks: RiskFlag[] = []
  const id = locale === 'id'

  const compliance: string[] = Array.isArray(a.compliance_requirements)
    ? a.compliance_requirements
    : []
  if (compliance.some(c => c !== 'None')) {
    risks.push({
      id: 'risk-compliance',
      risk: id ? 'Persyaratan compliance menambah beban implementasi' : 'Compliance requirements add implementation overhead',
      severity: 'MEDIUM',
      source: 'compliance_requirements',
      detected: true,
    })
  }

  if (scores.data < 50) {
    risks.push({
      id: 'risk-data-quality',
      risk: id ? 'Masalah kualitas data dapat menunda pelatihan model AI dan menurunkan akurasi' : 'Data quality issues may delay AI model training and reduce accuracy',
      severity: scores.data < 35 ? 'HIGH' : 'MEDIUM',
      source: 'data_quality',
      detected: true,
    })
  }

  if (
    a.leadership_alignment?.includes('No alignment') ||
    a.leadership_alignment?.includes('needs convincing')
  ) {
    risks.push({
      id: 'risk-leadership',
      risk: id ? 'Keselarasan Executive yang kurang dapat menghambat pendanaan inisiatif dan adopsi' : 'Insufficient leadership alignment may stall initiative funding and adoption',
      severity: 'HIGH',
      source: 'leadership_alignment',
      detected: true,
    })
  }

  if (a.change_readiness?.includes('Resistant')) {
    risks.push({
      id: 'risk-change',
      risk: id ? 'Resistensi organisasi terhadap perubahan dapat melemahkan adopsi' : 'Organisational resistance to change could undermine adoption',
      severity: 'HIGH',
      source: 'change_readiness',
      detected: true,
    })
  }

  if (a.budget_allocated?.includes('No budget')) {
    risks.push({
      id: 'risk-budget',
      risk: id ? 'Tidak adanya anggaran khusus meningkatkan risiko proyek terhenti di tengah implementasi' : 'No dedicated budget increases risk of project stalling mid-implementation',
      severity: 'HIGH',
      source: 'budget_allocated',
      detected: true,
    })
  }

  if (scores.process < 45) {
    risks.push({
      id: 'risk-process',
      risk: id ? 'Proses yang tidak terdokumentasi atau tidak terstandardisasi membuat otomasi rapuh' : 'Undocumented or unstandardized processes make automation fragile',
      severity: 'MEDIUM',
      source: 'process_documentation',
      detected: false,
    })
  }

  // FIX #10: Previously missing risk rules — caused 0 risks for cases that
  // clearly have constraint mismatches (confirmed under-detection in QA).

  // Budget vs Ambition — currency-aware: an IDR "Rp 100 – 500 juta" answer
  // and a USD "$10k - $50k" answer must hit the same rule threshold.
  const budgetMid = parseBudgetMidpointUSD(a.budget_range, parseCurrencyCode(a.currency))
  const targetAuto = parsePct(a.target_automation)
  if (budgetMid !== null && budgetMid <= 5_000 && targetAuto !== null && targetAuto >= 75) {
    risks.push({
      id: 'risk-budget-ambition',
      risk: id
        ? 'Target otomasi 75–90% dalam 12 bulan sangat ambisius untuk anggaran di bawah $10rb, yang secara signifikan meningkatkan risiko keterlambatan jadwal.'
        : 'Target automation of 75–90% within 12 months is highly ambitious for a sub-$10k budget, significantly increasing timeline slippage risk.',
      severity: 'HIGH',
      source: 'budget_range',
      detected: true,
    })
  }

  // Solo operator single point of failure
  const ftes = parseFteCount(a.fte_count)
  const manualHrs = resolveManualHours(a, ftes).totalWeekly
  if ((ftes !== null && ftes <= 1) && (manualHrs !== null && manualHrs >= 10)) {
    risks.push({
      id: 'risk-solo-operator',
      risk: id
        ? 'Seluruh implementasi otomasi bergantung pada satu orang. Sakit, perluasan lingkup kerja yang tidak terkendali, atau pengalihan fokus dapat menghentikan seluruh program.'
        : 'All automation implementation depends on a single person. Illness, scope creep, or context switching can stall the entire program.',
      severity: 'MEDIUM',
      source: 'fte_count',
      detected: true,
    })
  }

  // Pre-revenue + sub-$10k budget
  const isPreRevenue =
    a.annual_revenue?.toLowerCase().includes('pre-revenue') ||
    a.annual_revenue?.toLowerCase().includes('startup')
  if (isPreRevenue && budgetMid !== null && budgetMid <= 5_000) {
    risks.push({
      id: 'risk-prerevenue-cash',
      risk: id
        ? 'Berinvestasi pada perangkat otomasi sebelum pendapatan stabil menciptakan risiko keuangan (runway) jika hasil otomasi memakan waktu lebih lama dari yang diproyeksikan.'
        : 'Investing in automation tooling before revenue is established creates financial runway risk if automation outcomes take longer than projected.',
      severity: 'MEDIUM',
      source: 'annual_revenue',
      detected: true,
    })
  }

  // Large automation gap
  const currentAuto = parsePct(a.automation_current)
  const timelineMonths = parseTimelineMonths(a.success_timeline)
  if (
    currentAuto !== null &&
    targetAuto !== null &&
    currentAuto <= 25 &&
    targetAuto >= 75 &&
    (timelineMonths === null || timelineMonths <= 12)
  ) {
    risks.push({
      id: 'risk-automation-gap',
      risk: id
        ? `Cakupan otomasi saat ini (~${Math.round(currentAuto)}%) dibandingkan dengan target (${Math.round(targetAuto)}%) menunjukkan kesenjangan ${Math.round(targetAuto - currentAuto)}%, ambisius untuk jangka waktu 12 bulan dan mungkin memerlukan implementasi bertahap.`
        : `Current automation coverage (~${Math.round(currentAuto)}%) vs target (${Math.round(targetAuto)}%) represents a ${Math.round(targetAuto - currentAuto)}% gap, ambitious for a 12-month timeline and may require phased implementation.`,
      severity: 'LOW',
      source: 'automation_current',
      detected: true,
    })
  }

  const order: Record<RiskFlag['severity'], number> = { HIGH: 0, MEDIUM: 1, LOW: 2 }
  return risks.sort((rA, rB) => order[rA.severity] - order[rB.severity])
}

// ---- Room for Improvement ----

/**
 * Derives a prioritised list of improvement areas from the dimension scores,
 * detected risks, and quantitative inputs. Each item carries an operational
 * impact statement plus a concrete before → after picture. This is consumed by
 * the result page AND fed into the AI System Blueprint generator as extra
 * context, so it must be deterministic (no LLM / randomness).
 */
/** Strategy-card goal clause, derived from the actual quantified_goal answer
 *  (it used to assert "not yet fully quantified" even for users who had
 *  specific metrics). */
function goalClause(quantifiedGoal: string | undefined, locale: Locale): string {
  const id = locale === 'id'
  if (quantifiedGoal?.includes('specific metrics')) return id ? 'tujuan sudah memiliki metrik spesifik' : 'objectives already have specific metrics'
  if (quantifiedGoal?.includes('not quantified')) return id ? 'tujuan belum terukur' : 'objectives are not yet quantified'
  if (quantifiedGoal?.includes('still exploring')) return id ? 'tujuan masih dalam tahap eksplorasi' : 'objectives are still being explored'
  return id ? 'tujuan belum sepenuhnya terukur' : 'objectives are not yet fully quantified'
}

function buildRoomForImprovement(
  scores: DimensionScores,
  q: DiagnosticContext['quantitative'],
  a: DiagnosticAnswers,
  locale: Locale = 'en',
): ImprovementItem[] {
  const items: ImprovementItem[] = []
  const id = locale === 'id'

  const priorityFromScore = (score: number): ImprovementItem['priority'] =>
    score < 45 ? 'high' : score < 70 ? 'medium' : 'low'

  const currentAuto = q.currentAutomationPct ?? null
  const targetAuto = q.targetAutomationPct ?? null
  const manualHrs = q.totalManualHoursWeekly

  // --- Process dimension ---
  if (scores.process < 75) {
    items.push({
      id: 'rfi-process',
      area: 'Process',
      title: id ? 'Dokumentasikan & standardisasi alur kerja inti' : 'Document & standardise core workflows',
      priority: priorityFromScore(scores.process),
      currentState: id
        ? (a.process_documentation
          ? `Proses ${humanizeAnswerId('process_documentation', a.process_documentation)} terdokumentasi dan ${(a.workflow_standardization ? humanizeAnswerId('workflow_standardization', a.workflow_standardization) : 'sebagian terstandardisasi').toLowerCase()}.`
          : 'Proses utama hanya sebagian terdokumentasi dan terstandardisasi, sehingga otomasi menjadi rapuh.')
        : (a.process_documentation
          ? `${a.process_documentation} of key processes are documented${a.workflow_standardization ? `; workflow standardisation: ${String(a.workflow_standardization).toLowerCase()}` : ''}.`
          : 'Key processes are only partially documented and standardised, making automation fragile.'),
      recommendedAction: id
        ? 'Petakan 3–5 proses dengan volume tertinggi secara menyeluruh, catat input/output dan aturan pengambilan keputusan, lalu standardisasi variasinya menjadi satu alur baku sebelum melakukan otomasi.'
        : 'Map the top 3–5 highest-volume processes end-to-end, capture inputs/outputs and decision rules, and standardise variations into a single canonical flow before automating.',
      operationalImpact: id
        ? 'Proses yang terstandardisasi dan terdokumentasi mengurangi pengerjaan ulang saat otomasi, mempersingkat proses onboarding, dan membuat agen AI jauh lebih andal karena bekerja dengan input yang konsisten.'
        : 'Standardised, documented processes reduce automation rework, shorten onboarding, and make AI agents far more reliable because they act on consistent inputs.',
      before: id
        ? 'Setiap anggota tim menjalankan proses dengan cara yang sedikit berbeda; pengetahuan penting hanya ada di kepala masing-masing orang.'
        : 'Each team member runs the process slightly differently; tribal knowledge lives in people’s heads.',
      after: id
        ? 'Satu alur yang terdokumentasi dan terstandardisasi per proses, siap diserahkan ke agen AI atau karyawan baru tanpa perlu pelatihan ulang.'
        : 'One documented, standardised flow per process, ready to hand to an AI agent or new hire without retraining.',
    })
  }

  // --- Data dimension ---
  if (scores.data < 75) {
    items.push({
      id: 'rfi-data',
      area: 'Data',
      title: id ? 'Pusatkan & bersihkan data operasional' : 'Centralise & clean operational data',
      priority: priorityFromScore(scores.data),
      currentState: id
        ? (a.data_centralization
          ? `Data ${humanizeAnswerId('data_centralization', a.data_centralization).toLowerCase()}; ${a.data_quality ? humanizeAnswerId('data_quality', a.data_quality).toLowerCase() : 'kualitasnya bervariasi'}.`
          : 'Data tersebar di berbagai sistem dengan kualitas yang tidak konsisten, sehingga membatasi akurasi AI.')
        : (a.data_centralization
          ? `Data centralisation: ${String(a.data_centralization).toLowerCase()}; data quality: ${String(a.data_quality || 'not assessed').toLowerCase()}.`
          : 'Data is spread across systems with inconsistent quality, limiting AI accuracy.'),
      recommendedAction: id
        ? 'Satukan sumber data yang memasok alur kerja prioritas ke dalam satu sumber kebenaran (atau hubungkan melalui API), lalu tambahkan validasi dasar untuk memperbaiki masalah kualitas sejak data dimasukkan.'
        : 'Consolidate the data sources that feed the priority workflows into a single source of truth (or connect them via APIs), then add basic validation to fix quality issues at entry.',
      operationalImpact: id
        ? 'Data yang bersih dan terpusat adalah faktor pendorong terbesar untuk kualitas output AI. Ini memangkas rekonsiliasi manual dan mengurangi penanganan kesalahan di tahap selanjutnya.'
        : 'Clean, centralised data is the single biggest driver of AI output quality. It cuts manual reconciliation and reduces error-handling downstream.',
      before: id
        ? 'Staf menarik dan merekonsiliasi data secara manual dari berbagai alat sebelum membuat keputusan atau laporan apa pun.'
        : 'Staff manually pull and reconcile data from multiple tools before any decision or report.',
      after: id
        ? 'Satu lapisan data yang terhubung memasok alur kerja secara otomatis, tanpa langkah rekonsiliasi manual.'
        : 'A single connected data layer feeds workflows automatically, no manual reconciliation step.',
    })
  }

  // --- Automation gap (operational) ---
  if (currentAuto !== null && targetAuto !== null && targetAuto - currentAuto >= 15) {
    // Keep the gap exact (e.g. 32.5%) — rounding here made this card disagree
    // with the Next Steps / Room for Improvement narratives built elsewhere.
    const gap = targetAuto - currentAuto
    const gapStr = formatGapPct(gap, locale)
    // Weekly hours actually recoverable by closing the gap — same formula as
    // calculateROI (manual hrs × gap × 75% efficiency), so this narrative can
    // never disagree with the report's "Hours Reclaimed/yr" figure.
    const weeklyReclaimable =
      manualHrs != null ? Math.round(manualHrs * (gap / 100) * 0.75) : null
    items.push({
      id: 'rfi-automation-gap',
      area: 'Automation Coverage',
      title: id ? `Tutup Kesenjangan Otomasi (${gapStr})` : `Close the Automation Gap (${gapStr})`,
      priority: gap >= 40 ? 'high' : 'medium',
      currentState: id
        ? `Tim Anda saat ini mengotomasi ${formatGapPct(currentAuto, locale)} dari pekerjaan yang menjadi ruang lingkup, sementara target yang ditetapkan adalah ${formatGapPct(targetAuto, locale)}. Selisih ${gapStr} di antaranya adalah pekerjaan berulang yang masih dikerjakan secara manual. Peluang paling langsung untuk efisiensi yang belum tergarap.`
        : `Your team currently automates ${formatGapPct(currentAuto, locale)} of in-scope work against a stated target of ${formatGapPct(targetAuto, locale)}. The ${gapStr} between them is repetitive work still handled manually, your most immediate opportunity for untapped efficiency.`,
      recommendedAction: id
        ? 'Urutkan otomasi secara bertahap: mulai dari tugas dengan volume tertinggi dan kompleksitas terendah (quick win) untuk membangun momentum, lalu perluas ke alur kerja multi-langkah.'
        : 'Sequence automation in phases: start with the highest-volume, lowest-complexity tasks (quick wins) to build momentum, then expand to multi-step workflows.',
      operationalImpact: id
        ? (weeklyReclaimable != null
          ? `Menutup kesenjangan ini akan mengubah sekitar ${weeklyReclaimable} dari sekitar ${String(manualHrs).replace('.', ',')} jam kerja manual/minggu menjadi kapasitas terotomasi (setelah faktor efisiensi 75%), sehingga membebaskan tim untuk tugas yang lebih bernilai.`
          : 'Menutup kesenjangan ini mengalihkan usaha manual yang berulang ke pekerjaan yang lebih bernilai.')
        : (weeklyReclaimable != null
          ? `Closing this gap converts roughly ${weeklyReclaimable} of the ~${manualHrs} manual hours/week into automated capacity (after a 75% efficiency factor), freeing the team for higher-value tasks.`
          : 'Closing this gap redirects repetitive manual effort toward higher-value work.'),
      before: id
        ? `Sekitar ${formatGapPct(100 - currentAuto, locale)} dari pekerjaan dalam ruang lingkup masih dikerjakan secara manual dan berulang.`
        : `Roughly ${formatGapPct(100 - currentAuto, locale)} of in-scope work is still manual and repetitive.`,
      after: id
        ? `Hingga ${formatGapPct(targetAuto, locale)} dari pekerjaan dalam ruang lingkup berjalan otomatis, dengan pengawasan manusia hanya pada pengecualian.`
        : `Up to ${formatGapPct(targetAuto, locale)} of in-scope work runs automatically with human oversight only on exceptions.`,
    })
  }

  // --- Strategy dimension ---
  if (scores.strategy < 70) {
    items.push({
      id: 'rfi-strategy',
      area: 'Strategy',
      title: id ? 'Kaitkan otomasi dengan KPI yang terukur' : 'Tie automation to measurable KPIs',
      priority: priorityFromScore(scores.strategy),
      currentState: id
        ? (a.kpi_tracking
          ? `Pelacakan KPI: ${humanizeAnswerId('kpi_tracking', a.kpi_tracking).toLowerCase()}; ${goalClause(a.quantified_goal, 'id')}.`
          : 'Tujuan belum dikaitkan dengan metrik spesifik yang terlacak.')
        : (a.kpi_tracking
          ? `KPI tracking: ${String(a.kpi_tracking).toLowerCase()}; ${goalClause(a.quantified_goal, 'en')}.`
          : 'Goals are not yet tied to specific, tracked metrics.'),
      recommendedAction: id
        ? 'Tetapkan 2–3 KPI terukur per otomasi (misalnya jam yang dihemat/minggu, waktu siklus, tingkat kesalahan) dan hubungkan ke dashboard otomatis sejak hari pertama.'
        : 'Define 2–3 quantified KPIs per automation (e.g. hours saved/week, cycle time, error rate) and wire them into an automated dashboard from day one.',
      operationalImpact: id
        ? 'KPI yang terukur memungkinkan Anda membuktikan ROI lebih awal, memprioritaskan otomasi berikutnya, dan mendeteksi penurunan performa sebelum membesar.'
        : 'Measurable KPIs let you prove ROI early, prioritise the next automation, and catch regressions before they compound.',
      before: id ? 'Dampak otomasi dirasakan secara anekdotal namun tidak terukur.' : 'Impact of automation is felt anecdotally but not measured.',
      after: id ? 'Setiap otomasi melaporkan metriknya secara real-time, sehingga ROI dan prioritas berikutnya menjadi jelas.' : 'Every automation reports live metrics, making ROI and next priorities obvious.',
    })
  }

  // --- People dimension ---
  if (scores.people < 65) {
    items.push({
      id: 'rfi-people',
      area: 'People',
      title: id ? 'Bangun kepemilikan AI internal' : 'Build internal AI ownership',
      priority: priorityFromScore(scores.people),
      currentState: id
        ? (a.internal_capability
          ? `Kapabilitas internal: ${humanizeAnswerId('internal_capability', a.internal_capability).toLowerCase()}.`
          : 'Kapabilitas internal terbatas untuk memiliki dan mengembangkan otomasi.')
        : (a.internal_capability
          ? `Internal capability: ${String(a.internal_capability).toLowerCase()}.`
          : 'Limited internal capability to own and extend automations.'),
      recommendedAction: id
        ? 'Tunjuk satu "automation champion" internal (penanggung jawab otomasi di dalam tim), libatkan dia sejak implementasi, dan dokumentasikan runbook agar tim bisa memelihara alur kerja tanpa bantuan eksternal.'
        : 'Designate an internal "automation champion", pair them with the implementation, and document runbooks so the team can maintain workflows without external help.',
      operationalImpact: id
        ? 'Kepemilikan internal mencegah otomasi menjadi usang dan mengurangi ketergantungan pada vendor eksternal untuk setiap perubahan.'
        : 'Internal ownership prevents automations from going stale and reduces dependence on outside vendors for every change.',
      before: id ? 'Setiap perubahan alur kerja membutuhkan bantuan eksternal atau justru terhambat.' : 'Every workflow change requires external help or stalls.',
      after: id ? 'Seorang pemilik internal memelihara dan mengembangkan otomasi secara mandiri.' : 'An internal owner maintains and extends automations independently.',
    })
  }

  // --- Governance dimension ---
  if (scores.governance < 65) {
    items.push({
      id: 'rfi-governance',
      area: 'Governance',
      // "Guardrail" stays in English: the literal Indonesian ("pagar
      // pembatas") means a roadside crash barrier and read as nonsense in a
      // governance section. The term is already current in Indonesian
      // business usage, so borrowing it is clearer than translating it.
      title: id ? 'Tetapkan guardrail anggaran & pengawasan' : 'Establish budget & oversight guardrails',
      priority: priorityFromScore(scores.governance),
      currentState: id
        ? (a.budget_allocated
          ? `Posisi anggaran: ${humanizeAnswerId('budget_allocated', a.budget_allocated).toLowerCase()}; keselarasan Executive: ${(a.leadership_alignment ? humanizeAnswerId('leadership_alignment', a.leadership_alignment) : 'belum jelas').toLowerCase()}.`
          : 'Kepemilikan anggaran dan pengawasan untuk otomasi belum terformalisasi.')
        : (a.budget_allocated
          ? `Budget posture: ${String(a.budget_allocated).toLowerCase()}; leadership alignment: ${String(a.leadership_alignment || 'unclear').toLowerCase()}.`
          : 'Budget ownership and oversight for automation are not yet formalized.'),
      recommendedAction: id
        ? 'Sisihkan pos anggaran khusus untuk otomasi, tetapkan alur persetujuan dan siklus tinjauan yang sederhana, serta tunjuk penanggung jawab yang jelas atas hasilnya.'
        : 'Secure a ring-fenced budget line for automation, define a simple approval and review cadence, and assign clear accountability for outcomes.',
      operationalImpact: id
        ? 'Guardrail yang jelas mencegah proyek terhenti di tengah jalan dan memastikan otomasi tetap terdanai, ditinjau, dan sejalan dengan prioritas.'
        : 'Clear guardrails prevent mid-project stalls and ensure automations stay funded, reviewed, and aligned with priorities.',
      before: id ? 'Pekerjaan otomasi bersaing secara ad-hoc untuk mendapatkan pendanaan dan perhatian.' : 'Automation work competes ad-hoc for funding and attention.',
      after: id ? 'Anggaran khusus dan alur tinjauan rutin menjaga program tetap pada jalurnya.' : 'A dedicated budget and review cadence keep the program on track.',
    })
  }

  // Sort by priority: high → medium → low
  const order: Record<ImprovementItem['priority'], number> = { high: 0, medium: 1, low: 2 }
  return items.sort((x, y) => order[x.priority] - order[y.priority])
}

// ---- Main export ----

const RFI_ANSWER_KEYS: RfiAnswerKey[] = [
  'process_documentation', 'workflow_standardization', 'data_centralization', 'data_quality',
  'kpi_tracking', 'quantified_goal', 'internal_capability', 'budget_allocated', 'leadership_alignment',
]

function pickRfiAnswers(answers: DiagnosticAnswers): Partial<Record<RfiAnswerKey, string>> {
  const out: Partial<Record<RfiAnswerKey, string>> = {}
  for (const key of RFI_ANSWER_KEYS) {
    if (typeof answers[key] === 'string' && answers[key]) out[key] = answers[key]
  }
  return out
}

/** Findings that do not come from the answers (e.g. metrics of an attached spreadsheet). Never change a score. */
export interface DiagnosticContextExtras {
  spreadsheetQuality?: SpreadsheetQuality | null
  /** Profiles of attached procedure documents (SOPs); the text is never kept. */
  sopProfiles?: SopProfile[] | null
  /** Whether a website address or a document text was provided; only used to name missing evidence. */
  hasWebsite?: boolean
  hasDocument?: boolean
  /** Internal: building a what-if variant. Skips scenarios and side effects (localStorage, server save). */
  scenarioOnly?: boolean
  /** Recommend from the process library instead of the six fixed opportunities (ADR-027). Default: processEngineMode() is 'v1'. */
  processEngine?: boolean
  /** What the AI matcher found (lib/processExtraction.ts). Absent or null: the keyword matcher is used. */
  processMatches?: ProcessMatch[] | null
}

/** Team-size bands used to show a range when the real team size was not given. People = band midpoint. */
const TEAM_SIZE_BANDS: { label: string; answer: string; people: number }[] = [
  { label: '1-5', answer: '1-5 FTEs', people: 3 },
  { label: '6-15', answer: '6-15 FTEs', people: 10 },
  { label: '16-50', answer: '16-50 FTEs', people: 33 },
]

function buildTeamSizeNeeded(answers: DiagnosticAnswers, extras: DiagnosticContextExtras): TeamSizeNeeded {
  return {
    bands: TEAM_SIZE_BANDS.map(b => {
      const k = buildDiagnosticContext({ ...answers, fte_count: b.answer }, { ...extras, scenarioOnly: true }).calculations
      return {
        label: b.label,
        people: b.people,
        // Only the labor value scales cleanly with headcount; ROI and payback also depend on an investment that is
        // itself guessed from team size, so they are not shown as a range.
        annualSavingsLocal: k.totalAnnualSavingsLocal ?? null,
      }
    }),
  }
}

export function buildDiagnosticContext(answers: DiagnosticAnswers, extras: DiagnosticContextExtras = {}): DiagnosticContext {
  const companyName = answers.companyName || answers.company_name || 'Your Organisation'
  const currencyCode = parseCurrencyCode(answers.currency)

  const currentAutoPct = parsePct(answers.automation_current)
  const targetAutoPct = answers.target_automation ? parsePct(answers.target_automation) : 70
  const budgetMidpointUSD = parseBudgetMidpointUSD(answers.budget_range, currencyCode)
  const timelineMonths = parseTimelineMonths(answers.success_timeline)
  const fteCountInScope = parseFteCount(answers.fte_count)
  const manualHours = resolveManualHours(answers, fteCountInScope)
  const totalManualHoursWeekly = manualHours.totalWeekly

  const quantitative: DiagnosticContext['quantitative'] = {
    ticketVolumePerDay: null,
    ahtCurrentMinutes: null,
    ahtTargetMinutes: null,
    costCurrentPerTicket: null,
    costTargetPerTicket: null,
    totalManualHoursWeekly,
    manualHoursPerPersonWeekly: manualHours.perPerson,
    teamSizeCounted: manualHours.people,
    teamSizeSource: manualHours.source,
    fteCountInScope,
    hourlyCostLocal: parseHourlyCostLocal(answers.hourly_cost),
    currentAutomationPct: currentAutoPct,
    targetAutomationPct: targetAutoPct,
    budgetMidpointUSD,
    timelineMonths,
    volumeGrowthPct: parseVolumeGrowthPct(answers.volume_growth_12m),
  }

  const scores = calculateDimensionScores(answers)

  // FIX #3: Pass industry to calculateROI for correct labor rate.
  // Two passes: savings don't depend on the investment, so the first pass
  // feeds the opportunity ranking; the opportunities then size the required
  // investment, and the second pass appraises the case on it.
  const savingsPass = calculateROI(quantitative, currencyCode, answers.industry)
  const detected = (extras.processEngine ?? processEngineMode() === 'v1')
    ? detectProcesses(validateMatches(extras.processMatches ?? matchProcessesLocally(answers), answers), answers)
    : null
  // Nothing recognised → the original engine still gives the report something to say.
  const allocation = detected && detected.processes.length > 0
    ? allocateProcesses(detected.processes, totalManualHoursWeekly, scores)
    : null
  const rank = (savingsUSD: number | null, locale: Locale): RankedOpportunity[] => {
    const original = rankOpportunities(answers, scores, currencyCode, savingsUSD, locale)
    if (!allocation) return original
    const processes = buildProcessOpportunities(allocation, {
      scores,
      totalAnnualSavingsLocal: savingsUSD === null ? null : savingsUSD * getRate(currencyCode),
      formatMoney: (n) => formatLocalAmount(n, currencyCode, locale),
      classifyQuadrant,
      locale,
    })
    // Training is not a process: keep it, with its tracks pointing at the new top recommendation.
    const training = original.find((o) => o.trainingTracks)
    return training
      ? [...processes, { ...training, trainingTracks: buildTrainingTracks(answers, processes[0], locale) }]
      : processes
  }
  const opportunities = rank(savingsPass.totalAnnualSavingsUSD, 'en')
  const recommendedSoftware = selectSoftwareRecommendations({
    currency: currencyCode,
    industry: answers.industry,
    painPoints: String(answers.pain_points ?? '').split('\n').map((l) => l.trim()).filter(Boolean),
    opportunityTitles: opportunities.map((o) => o.title),
    processIds: allocation?.processes.map((p) => p.processId),
    budgetMidpointUSD,
    fteCountInScope,
    market: resolveMarket(answers.operating_country, currencyCode),
  })
  const requiredInvestment = estimateRequiredInvestment(
    opportunities,
    fteCountInScope,
    savingsPass.assumedHourlyRateUSD ?? DEFAULT_HOURLY_RATE_USD,
    answers.company_size,
    recommendedSoftware,
  )
  const calculations = calculateROI(quantitative, currencyCode, answers.industry, undefined, requiredInvestment)

  // D2 — damp the completeness-based confidence by how the manual-hours / FTE
  // estimates were sourced. Absent answer → neutral, so pre-D2 behaviour is
  // preserved exactly. Only the qualitative label changes; every figure above
  // is already computed and untouched.
  calculations.confidenceLevel = dampConfidenceByEstimateBasis(
    calculations.confidenceLevel,
    answers.estimate_basis,
  )

  const { totalAnnualSavingsUSD } = calculations

  // Bahasa Indonesia phase 2 — computed once, alongside the English version,
  // and stored on the context (never recomputed on a locale toggle). Same
  // numeric/decision fields as `opportunities`, only the prose differs.
  const opportunitiesId = rank(totalAnnualSavingsUSD, 'id')
  const risks = classifyRisks(answers, scores, 'en')
  const risksId = classifyRisks(answers, scores, 'id')
  const roomForImprovement = buildRoomForImprovement(scores, quantitative, answers, 'en')
  const roomForImprovementId = buildRoomForImprovement(scores, quantitative, answers, 'id')
  // Phase E1.2 — pure read-only derived pass over the same raw answers;
  // never touches scores/calculations. See computeScoreDrivers above.
  const scoreDrivers = computeScoreDrivers(answers, 'en')
  const scoreDriversId = computeScoreDrivers(answers, 'id')

  const compliance: string[] = Array.isArray(answers.compliance_requirements)
    ? answers.compliance_requirements.filter((c: string) => c !== 'None')
    : []

  const qualitative: DiagnosticContext['qualitative'] = {
    primaryObjective: answers.primary_objective || '',
    topPainPoints: answers.pain_points || '',
    compliance,
    implementApproach: answers.preferred_approach || '',
    aiCapability: answers.internal_capability || '',
    leadershipAlignment: answers.leadership_alignment || '',
    priorAIAttempts: answers.prior_ai_attempts || '',
    resistanceSources: [],
    // delay_consequence is multi-pick since 2026-08-25 — join for the
    // qualitative context so the AI reads prose, not a serialized array.
    delayConsequence: Array.isArray(answers.delay_consequence)
      ? answers.delay_consequence.join('; ')
      : answers.delay_consequence || '',
    errorTolerance: answers.risk_tolerance || '',
    dataResidency: answers.data_residency || '',
    annualRevenue: answers.annual_revenue || '',
    industry: answers.industry || '',
    companySize: answers.company_size || '',
    // Slice-2 optional answers — context/narrative only, never read by any
    // scoreX() function or the driver table above.
    kpiBaseline: answers.kpi_baseline || '',
    processOwnership: answers.process_ownership || '',
    painPointHours: answers.pain_point_hours || '',
    // D2 — persisted so upgradeDiagnosticContext can re-apply the confidence
    // damper after any ROI recompute. Narrative/context only; never scored.
    estimateBasis: answers.estimate_basis || '',
    rfiAnswers: pickRfiAnswers(answers),
    operatingCountry: answers.operating_country || undefined,
    budgetCurrencyMismatch:
      typeof answers.budget_range === 'string' &&
      currencyCode !== 'USD' &&
      !isBandForCurrency('budget', currencyCode, answers.budget_range) &&
      isBandForCurrency('budget', 'USD', answers.budget_range)
        ? answers.budget_range
        : undefined,
  }

  const contradictions = detectContradictions(answers)
  if (allocation?.statedExceedsTotal) {
    contradictions.push({
      id: 'pain_hours_vs_total',
      kind: 'check',
      questions: ['pain_point_hours', 'manual_hours_per_person'],
      en: 'The hours given for each problem add up to more than the total manual hours of the team. The report scaled them down to fit the total.',
      id_: 'Jam yang disebut untuk tiap masalah melebihi total jam kerja manual tim. Laporan mengecilkannya agar pas dengan totalnya.',
    })
  }
  const figureOrigins = buildFigureOrigins(answers, calculations, quantitative)

  const context: DiagnosticContext = {
    company: companyName,
    currency: currencyCode,
    submittedAt: new Date().toISOString(),
    quantitative,
    calculations,
    scores,
    opportunities,
    opportunitiesId,
    ...(allocation
      ? {
          opportunityEngine: 'process_v1' as const,
          processMatchSource: extras.processMatches ? 'ai' as const : 'local' as const,
          unmappedPains: detected!.unmapped,
          ...(allocation.coverage ? { hoursCoverage: allocation.coverage } : {}),
        }
      : {}),
    risks,
    risksId,
    roomForImprovement,
    roomForImprovementId,
    scoreDrivers,
    scoreDriversId,
    qualitative,
    contradictions,
    figureOrigins,
    evidenceGaps: buildEvidenceGaps({
      answers,
      origins: figureOrigins,
      contradictions,
      hasWebsite: !!extras.hasWebsite,
      hasDocument: !!extras.hasDocument,
      spreadsheet: extras.spreadsheetQuality,
      sopProfiles: extras.sopProfiles,
    }),
    ...(extras.spreadsheetQuality ? { dataQuality: extras.spreadsheetQuality } : {}),
    // The per-person hours were multiplied by ONE person because team size was not given: ROI, NPV and payback
    // would be built on that guess, so the report shows a range by team-size band instead.
    ...(!extras.scenarioOnly && quantitative.teamSizeSource === 'assumed_one'
      ? { teamSizeNeeded: buildTeamSizeNeeded(answers, extras) }
      : {}),
  }

  if (extras.scenarioOnly) return context

  try {
    localStorage.setItem('aivory_diagnostic_context', JSON.stringify(context))
  } catch {
    // localStorage unavailable (SSR or quota exceeded) — silently continue
  }

  // Async per-user Postgres write for DiagnosticContext — fire-and-forget
  if (typeof window !== 'undefined') {
    import('@/lib/reportStorage').then(({ saveDiagnosticContext }) => {
      saveDiagnosticContext(context).catch((err) => {
        console.error('[buildDiagnosticContext] server save failed:', err)
      })
    }).catch(() => { /* reportStorage unavailable */ })
  }

  return context
}


// ---- Backward-compatible upgrade for stored (old) diagnostic contexts ----

/**
 * Upgrades a previously-stored DiagnosticContext so that results created before
 * the ROI methodology fix and the "Room for Improvement" feature show the new
 * data WITHOUT requiring the user to retake the diagnostic.
 *
 * It recomputes:
 *  - `calculations` using the corrected labor-rate methodology + transparency
 *    fields (only when the stored context lacks `assumedHourlyRateUSD`).
 *  - `roomForImprovement` from the stored scores + quantitative inputs
 *    (only when missing).
 *
 * It also regenerates `opportunities` when the stored list is empty (legacy
 * contexts persisted by older builds) — see the healing block below.
 * Everything else (scores, risks, qualitative) is preserved.
 * The upgraded context is re-persisted to localStorage so the blueprint
 * generator and subsequent loads also benefit, and we avoid recomputing on
 * every render. The function is idempotent and pure for already-upgraded input.
 */
export function upgradeDiagnosticContext(
  context: DiagnosticContext,
  industryHint?: string,
): DiagnosticContext {
  if (!context || typeof context !== 'object') return context

  let changed = false
  let calculations = context.calculations

  // Old calculations lack the transparency fields → they were produced by the
  // buggy flat-$8/hr or flat-$15/hr methodology. Recompute with the corrected logic.
  //
  // We re-run ROI if:
  //   a) The transparency fields are missing entirely (very old context), OR
  //   b) assumedHourlyRateUSD is ≤ 15 — indicates the old buggy $8 or $15 fallback
  //      was used instead of the industry-aware rate.
  const calc = calculations as Partial<ROIProjection> | undefined
  const storedRate = calc?.assumedHourlyRateUSD
  // The ≤$15 heuristic alone also matched VALID current-methodology rates
  // (every IDR/OMR report ≈ US$2–12/hr; USD small teams at $13–15/hr), so
  // those reports were recomputed at today's FX on every open and drifted
  // from the saved/PDF'd figures. `rateBenchmarkLabel` is written by every
  // calculateROI since the per-country wage anchors shipped — its presence
  // means the stored figures already come from the corrected methodology.
  const needsRoiUpgrade =
    !!context.quantitative &&
    (
      !calc ||
      storedRate === undefined ||
      storedRate === null ||
      (!calc.rateBenchmarkLabel && storedRate <= 15)   // $8 or $15 = old default fallback, not industry-aware
    )

  if (needsRoiUpgrade) {
    const currencyCode = parseCurrencyCode(context.currency)

    // Industry resolution priority:
    //  1. Explicit hint passed in (from saved progress)
    //  2. Stored in qualitative.industry (new contexts)
    //  3. Infer from scores: high strategy (≥70) + high data (≥60) → Tech proxy
    //  4. Use $30/hr default (not $15) if completely unknown
    let industry = industryHint || context.qualitative?.industry || undefined

    if (!industry && context.scores) {
      const { strategy = 0, data = 0, people = 0 } = context.scores
      if (strategy >= 70 && data >= 50 && people >= 70) {
        // High-scoring orgs in all three dimensions are typically tech/software companies
        industry = 'Technology / Software'
      } else if (data >= 60) {
        industry = 'Finance / Banking'  // data-heavy but lower people/strategy
      }
      // Otherwise leave undefined → DEFAULT_HOURLY_RATE_USD ($30) kicks in
    }

    calculations = calculateROI(context.quantitative, currencyCode, industry)
    // D2 — the recompute above resets confidence to the raw completeness-based
    // value, so re-apply the estimate-basis damper from the stored answer.
    // Pre-D2 contexts have no `estimateBasis` → neutral no-op → identical to
    // today (no regression on legacy reports).
    calculations = {
      ...calculations,
      confidenceLevel: dampConfidenceByEstimateBasis(
        calculations.confidenceLevel,
        context.qualitative?.estimateBasis,
      ),
    }
    changed = true
  }

  // Reports saved before the transformation cost model price the case on Aivory's own SKUs: either with the
  // plan inside the figures (before 2026-11-06) or with only Aivory's package + setup (2026-11-06 to now).
  // Those are re-priced when opened, from their stored answers and scope: the user's own setup effort plus the
  // software the report recommends, with Aivory shown as a delivery option next to it. Otherwise the same page
  // would mix the old figures with the new recommendation. Idempotent: a re-priced report carries
  // costModel 'transformation' and is left alone. Needs the stored opportunities (the scope).
  if (!needsRoiUpgrade && context.quantitative && Array.isArray(context.opportunities) && context.opportunities.length > 0
      && calc?.investmentBasis === 'required' && calc.requiredInvestment
      && calc.requiredInvestment.costModel !== 'transformation') {
    const ri = calc.requiredInvestment
    const currencyCode = parseCurrencyCode(context.currency)
    const picks = selectSoftwareForContext(context as never, context.opportunities.map((o) => o.title), currencyCode)
    const repriced = estimateRequiredInvestment(
      context.opportunities,
      context.quantitative.fteCountInScope ?? null,
      ri.setupHourlyRateUSD,
      context.qualitative?.companySize,
      picks,
    )
    const reRun = calculateROI(
      context.quantitative,
      currencyCode,
      context.qualitative?.industry,
      undefined,
      repriced,
    )
    calculations = {
      ...reRun,
      confidenceLevel: dampConfidenceByEstimateBasis(reRun.confidenceLevel, context.qualitative?.estimateBasis),
    }
    changed = true
  }

  // Reports priced on the transformation model before the NPV range existed carry no scenario NPV, so the page would
  // fall back to a ROI range that saturates into three identical numbers. Re-run the same calculation with the stored
  // investment so the NPV range exists. Idempotent: once the fields are present this is skipped.
  if (context.quantitative && calculations && calc?.investmentBasis === 'required' && calc.requiredInvestment
      && calc.requiredInvestment.costModel === 'transformation'
      && !(calculations as Partial<ROIProjection>).scenarioHorizonNPVLocal) {
    const currencyCode = parseCurrencyCode(context.currency)
    const reRun = calculateROI(
      context.quantitative,
      currencyCode,
      context.qualitative?.industry,
      undefined,
      calc.requiredInvestment,
    )
    calculations = {
      ...reRun,
      confidenceLevel: dampConfidenceByEstimateBasis(reRun.confidenceLevel, context.qualitative?.estimateBasis),
    }
    changed = true
  }

  // Generate Room for Improvement if the stored context predates the feature.
  // Always regenerated from the latest copy. Contexts stored since
  // 2026-10-10 carry the quoted answers (qualitative.rfiAnswers), so BOTH
  // locales regenerate answer-specific; older contexts only have two hints,
  // so EN falls back to generic copy and the stored ID list is kept.
  let roomForImprovement = context.roomForImprovement
  let roomForImprovementId = context.roomForImprovementId
  if (context.scores && context.quantitative) {
    const rfiAnswers = context.qualitative?.rfiAnswers
    const hints: DiagnosticAnswers = rfiAnswers ?? {
      internal_capability: context.qualitative?.aiCapability,
      leadership_alignment: context.qualitative?.leadershipAlignment,
    }
    roomForImprovement = buildRoomForImprovement(context.scores, context.quantitative, hints, 'en')
    if (rfiAnswers) {
      roomForImprovementId = buildRoomForImprovement(context.scores, context.quantitative, hints, 'id')
    }
    changed = true
  }

  // Heal legacy contexts whose stored opportunity list is empty. The current
  // rankOpportunities always returns at least one candidate (the always-on
  // cross-system reporting fallback), so an empty array can only mean the
  // context was persisted by an older build — regenerate from what the
  // context still carries instead of preserving a hole in the report forever.
  let opportunities = context.opportunities
  if ((!Array.isArray(opportunities) || opportunities.length === 0) && context.scores) {
    const currencyCode = parseCurrencyCode(context.currency)
    const approxAnswers: DiagnosticAnswers = {}
    if (typeof context.qualitative?.topPainPoints === 'string') {
      approxAnswers.pain_points = context.qualitative.topPainPoints
    }
    opportunities = rankOpportunities(
      approxAnswers,
      context.scores,
      currencyCode,
      (calculations as Partial<ROIProjection> | undefined)?.totalAnnualSavingsUSD ?? null,
    )
    changed = true
  }

  if (!changed) return context

  const upgraded: DiagnosticContext = { ...context, calculations, roomForImprovement, roomForImprovementId, opportunities }

  try {
    localStorage.setItem('aivory_diagnostic_context', JSON.stringify(upgraded))
  } catch {
    // localStorage unavailable — return the upgraded object anyway
  }

  return upgraded
}
