/**
 * The diagnostic figures a roadmap is built on.
 *
 * Roadmap generation used to receive `aivory_deep_result` (the AI analysis),
 * which has no `calculations` or `quantitative`. The prompt told the model to
 * quote those fields, so with no values to quote it printed their names:
 * "calculations.hoursReclaimedPerYear" as a KPI target. The figures live in
 * the DiagnosticContext, loaded here the same way the report page loads it.
 */
import type { AiryRoadmap } from '@/types/roadmap'
import { withoutTeamDependentFigures } from '@/lib/teamDependentFigures'
import { formatLocalAmount, parseCurrencyCode } from '@/lib/resultFormatters'
import { getRoiHorizonYears } from '@/lib/roiHorizon'

type Locale = 'en' | 'id'
type Diagnostics = Record<string, any>

/** Browser: the signed-in user's report figures, or {} when there is no report. */
export async function loadRoadmapDiagnostics(): Promise<Diagnostics> {
  try {
    const { loadDiagnosticContext } = await import('@/lib/reportStorage')
    const context = await loadDiagnosticContext()
    if (!context) return {}
    try {
      // Older reports are re-priced when opened; quote the same figures here.
      const { upgradeDiagnosticContext, ensureLiveRates } = await import('@/services/deepDiagnostic')
      await ensureLiveRates()
      return upgradeDiagnosticContext(context) as Diagnostics
    } catch {
      return context as Diagnostics
    }
  } catch {
    return {}
  }
}

/** Only what the roadmap prompt uses: the full context is ~25k characters, much of it the same text in two languages. */
export function pickRoadmapDiagnostics(context: Diagnostics, locale: Locale): Diagnostics {
  if (!context?.calculations && !context?.quantitative) return context ?? {}
  const localized = (key: string) => (locale === 'id' && context[`${key}Id`]) || context[key]
  const picked: Diagnostics = {
    company: context.company,
    currency: context.currency,
    scores: context.scores,
    quantitative: context.quantitative,
    calculations: context.calculations,
    qualitative: context.qualitative,
    opportunities: localized('opportunities'),
    risks: localized('risks'),
  }
  return Object.fromEntries(Object.entries(picked).filter(([, v]) => v !== undefined))
}

const MONEY = ['totalAnnualSavingsLocal', 'netAnnualSavingsLocal', 'annualLaborSavingsLocal', 'annualProcessSavingsLocal']
const MONTHS = ['paybackMonths', 'netPaybackMonths', 'grossPaybackMonths']
const ROI = ['horizonROIPercent', 'netHorizonROIPercent', 'grossHorizonROIPercent', 'threeYearROIPercent', 'netThreeYearROIPercent']
const HOURS = ['hoursReclaimedPerYear']
const SHARE = ['targetAutomationPct', 'currentAutomationPct']

// "calculations.x" / "quantitative.x", or one of the known names on its own.
const FIELD_NAME = new RegExp(
  `\\b(?:(?:calculations|quantitative|qualitative|scores)\\.([A-Za-z]\\w*)|(${[...MONEY, ...MONTHS, ...ROI, ...HOURS, ...SHARE, 'roiHorizonYears'].join('|')}))\\b%?`,
  'g',
)

function fieldValue(name: string, context: Diagnostics, locale: Locale): string | null {
  const calc = context?.calculations ?? {}
  const value = calc[name] ?? context?.quantitative?.[name]
  if (typeof value !== 'number' || !isFinite(value)) return null
  const id = locale === 'id'
  const num = (n: number) => n.toLocaleString(id ? 'id-ID' : 'en-US', { maximumFractionDigits: 1 })
  if (MONEY.includes(name)) {
    return `${formatLocalAmount(value, parseCurrencyCode(context.currency), locale)}${id ? ' per tahun' : ' per year'}`
  }
  if (MONTHS.includes(name)) return `${num(value)} ${id ? 'bulan' : 'months'}`
  if (ROI.includes(name)) {
    const years = getRoiHorizonYears(calc)
    return `${num(Math.round(value))}% (${id ? `ROI ${years} tahun` : `${years}-year ROI`})`
  }
  if (HOURS.includes(name)) return `${num(Math.round(value))} ${id ? 'jam per tahun' : 'hours per year'}`
  if (SHARE.includes(name)) return `${num(value)}%`
  if (name === 'roiHorizonYears') return `${num(value)} ${id ? 'tahun' : 'years'}`
  return null
}

/** Replaces field names the model left in a text with the client's value; `unknown` when there is none. */
function resolveText(text: string, context: Diagnostics, locale: Locale, unknown: string): string {
  let missing = false
  let found = false
  // The parenthetical after a name explains the field ("value from the user's answers"), not the client's number.
  const withNotes = new RegExp(`${FIELD_NAME.source}(?:\\s*\\([^)]*\\))?`, 'g')
  const resolved = text.replace(withNotes, (_match, prefixed?: string, bare?: string) => {
    found = true
    const value = fieldValue(prefixed ?? bare ?? '', context, locale)
    if (value === null) missing = true
    return value ?? ''
  })
  if (!found) return text
  return missing ? unknown : resolved.trim()
}

/**
 * Makes a roadmap safe to show: field names become values (also in roadmaps
 * saved before the fix), and every phase has its two lists.
 */
export function resolveRoadmapPlaceholders(roadmap: AiryRoadmap, rawContext: Diagnostics, locale: Locale): AiryRoadmap {
  const context = withoutTeamDependentFigures(rawContext ?? {})
  const toConfirm = locale === 'id' ? 'Perlu dikonfirmasi' : 'To be confirmed'
  const prose = (text: string | undefined) =>
    typeof text === 'string' ? resolveText(text, context, locale, '') || undefined : text
  return {
    ...roadmap,
    phases: (Array.isArray(roadmap.phases) ? roadmap.phases : []).map((phase) => ({
      ...phase,
      description: prose(phase.description),
      milestones: (Array.isArray(phase.milestones) ? phase.milestones : []).map((m) => ({ ...m, description: prose(m.description) })),
      kpis: (Array.isArray(phase.kpis) ? phase.kpis : []).map((k) => ({
        ...k,
        target: resolveText(String(k.target ?? ''), context, locale, toConfirm) || toConfirm,
      })),
    })),
  }
}
