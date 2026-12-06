/**
 * Where each input behind the report's numbers comes from.
 *
 * A report mixes things the user said, things read from a document or website,
 * and assumptions Aivory fills in when an answer is missing (a benchmark wage,
 * a default automation target, an estimated investment). Presented as one set
 * of confident figures they look equally solid. This names the origin of each
 * input so the reader can see how much of the case rests on their own data and
 * how much on assumptions.
 *
 * Findings only: never changes a score or a figure. Computed from the answers
 * and the ROI calculation that already ran, so it cannot disagree with them.
 *
 * `connected` (data read from a connected system) is part of the vocabulary but
 * nothing produces it yet: no connector feeds the diagnostic today.
 */
import type { DiagnosticContext, ROIProjection } from '@/types/diagnostic'

export type FigureOrigin = 'self' | 'document' | 'website' | 'connected' | 'model'

export interface FigureOriginItem {
  id: string
  origin: FigureOrigin
  en: string
  id_: string
  /** One short line on how the figure was arrived at; optional. */
  noteEn?: string
  noteId?: string
}

export const ORIGIN_LABEL: Record<FigureOrigin, { en: string; id: string }> = {
  self: { en: 'Self-reported', id: 'Diisi sendiri' },
  document: { en: 'From your document', id: 'Dari dokumen' },
  website: { en: 'From your website', id: 'Dari website' },
  connected: { en: 'From connected data', id: 'Dari data tersambung' },
  model: { en: 'Model estimate', id: 'Estimasi model' },
}

type Answers = Record<string, unknown>

const given = (v: unknown): boolean => typeof v === 'string' ? v.trim() !== '' : v !== undefined && v !== null

export function buildFigureOrigins(
  answers: Answers,
  calc: ROIProjection,
  quantitative: DiagnosticContext['quantitative'],
): FigureOriginItem[] {
  const out: FigureOriginItem[] = []

  out.push({
    id: 'scores',
    origin: 'self',
    en: 'Readiness scores',
    id_: 'Skor kesiapan',
    noteEn: 'Calculated by fixed rules from your answers. Nothing checks them against your data yet.',
    noteId: 'Dihitung dengan aturan tetap dari jawaban Anda. Belum ada yang mencocokkannya dengan data Anda.',
  })

  if (quantitative.totalManualHoursWeekly !== null) {
    out.push({
      id: 'manual_hours',
      origin: 'self',
      en: 'Manual hours per week',
      id_: 'Jam kerja manual per minggu',
      noteEn: 'The middle of the range you picked.',
      noteId: 'Nilai tengah dari rentang yang Anda pilih.',
    })
    if (quantitative.teamSizeSource === 'assumed_one') {
      out.push({
        id: 'team_size',
        origin: 'model',
        en: 'Team size',
        id_: 'Ukuran tim',
        noteEn: 'Not given, so one person was assumed.',
        noteId: 'Tidak diisi, jadi dihitung satu orang.',
      })
    } else if (quantitative.teamSizeSource === 'fte' || quantitative.teamSizeSource === 'solo') {
      out.push({
        id: 'team_size',
        origin: 'self',
        en: 'Team size',
        id_: 'Ukuran tim',
        noteEn: quantitative.teamSizeSource === 'fte' ? 'The middle of the range you picked.' : 'You work solo.',
        noteId: quantitative.teamSizeSource === 'fte' ? 'Nilai tengah dari rentang yang Anda pilih.' : 'Anda bekerja sendiri.',
      })
    }
  }

  if (calc.assumedHourlyRateUSD !== null) {
    const own = calc.hourlyRateSource === 'user'
    out.push({
      id: 'hourly_rate',
      origin: own ? 'self' : 'model',
      en: 'Cost of an hour of work',
      id_: 'Biaya satu jam kerja',
      noteEn: own
        ? 'The figure you gave.'
        : calc.hourlyCostRejected
          ? 'The figure you gave looked out of range, so a market benchmark was used.'
          : `Not given, so a market benchmark was used${calc.rateBenchmarkLabel ? ` (${calc.rateBenchmarkLabel})` : ''}.`,
      noteId: own
        ? 'Angka yang Anda berikan.'
        : calc.hourlyCostRejected
          ? 'Angka yang Anda berikan tampak di luar kewajaran, jadi dipakai patokan pasar.'
          : `Tidak diisi, jadi dipakai patokan pasar${calc.rateBenchmarkLabelId ?? calc.rateBenchmarkLabel ? ` (${calc.rateBenchmarkLabelId ?? calc.rateBenchmarkLabel})` : ''}.`,
    })
  }

  if (quantitative.currentAutomationPct !== null) {
    out.push({
      id: 'automation_now',
      origin: 'self',
      en: 'Current automation level',
      id_: 'Tingkat otomasi saat ini',
    })
  }
  const targetGiven = given(answers.target_automation)
  out.push({
    id: 'automation_target',
    origin: targetGiven ? 'self' : 'model',
    en: '12-month automation target',
    id_: 'Target otomasi 12 bulan',
    noteEn: targetGiven ? undefined : `Not given, so ${quantitative.targetAutomationPct ?? 70}% was assumed.`,
    noteId: targetGiven ? undefined : `Tidak diisi, jadi diasumsikan ${quantitative.targetAutomationPct ?? 70}%.`,
  })

  if (quantitative.volumeGrowthPct != null) {
    out.push({ id: 'growth', origin: 'self', en: 'Expected volume growth', id_: 'Perkiraan pertumbuhan volume' })
  }

  if (calc.efficiencyFactor) {
    out.push({
      id: 'efficiency',
      origin: 'model',
      en: 'Share of reclaimed hours that becomes savings',
      id_: 'Porsi jam yang dipulihkan yang menjadi penghematan',
      noteEn: `Aivory assumes ${Math.round(calc.efficiencyFactor * 100)}%.`,
      noteId: `Aivory mengasumsikan ${Math.round(calc.efficiencyFactor * 100)}%.`,
    })
  }

  if (calc.assumedBudgetMidpointUSD !== null) {
    const required = calc.investmentBasis === 'required'
    out.push({
      id: 'investment',
      origin: required ? 'model' : 'self',
      en: 'Investment used for payback and ROI',
      id_: 'Investasi untuk payback dan ROI',
      noteEn: required ? 'Estimated cost of the recommended scope, not a quote.' : 'Your stated budget.',
      noteId: required ? 'Estimasi biaya lingkup yang direkomendasikan, bukan penawaran harga.' : 'Anggaran yang Anda sebutkan.',
    })
  }

  if (calc.annualOngoingCostUSD != null) {
    out.push({
      id: 'running_cost',
      origin: 'model',
      en: 'Annual running cost',
      id_: 'Biaya berjalan tahunan',
      noteEn: 'Licences, upkeep and support, estimated.',
      noteId: 'Lisensi, pemeliharaan, dan dukungan, estimasi.',
    })
  }

  out.push({
    id: 'benchmarks',
    origin: 'model',
    en: 'Industry benchmarks',
    id_: 'Patokan industri',
    noteEn: 'Modelled estimates, not measured statistics.',
    noteId: 'Estimasi model, bukan statistik terukur.',
  })

  return out
}

/** How many of the listed inputs are the user's own versus assumed. Connected data counts as the user's. */
export function summarizeOrigins(items: FigureOriginItem[]): { own: number; model: number; total: number } {
  const model = items.filter(i => i.origin === 'model').length
  return { own: items.length - model, model, total: items.length }
}
