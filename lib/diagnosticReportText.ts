/**
 * Wording of the Deep Diagnostic PDF (drawn by lib/diagnosticReportPdf.ts).
 *
 * Rules for everything in this file: state the finding, name the number it comes from, stop. No sentence that
 * only introduces or restates another section, no claim the answers do not support, no em or en dashes.
 * "Value" (money) and "Executive" stay untranslated in Indonesian; "skor" is the word for a score.
 */
import type { DiagnosticContext, ImprovementItem, RankedOpportunity, RequiredInvestment, UnpricedItem } from '@/types/diagnostic'
import { DIM_LABELS, MATURITY_BANDS, fmtGap, maturityLevelLabel } from '@/lib/readinessNarrative'
import { formatPainPointHours, quantifyPainPoints } from '@/lib/bottleneckQuantification'
import { humanizeAnswerId } from '@/services/deepDiagnostic'

export type Locale = 'en' | 'id'

export const DIMENSIONS = ['strategy', 'data', 'process', 'people', 'governance', 'security'] as const
export type Dimension = (typeof DIMENSIONS)[number]

/** Removes em/en dashes from shared copy and AI text: ranges become "3 to 5", asides become commas. */
export function plain(text: string, locale: Locale): string {
  return text
    .replace(/(\d%?)\s*–\s*(?=\d)/g, `$1 ${locale === 'id' ? 'hingga' : 'to'} `)
    .replace(/\s*[—–]\s*/g, ', ')
    .replace(/,\s*,/g, ',')
    .replace(/ {2,}/g, ' ')
    .trim()
}

const str = (v: unknown): string => {
  if (v == null) return ''
  if (Array.isArray(v)) return v.map(String).map((s) => s.trim()).filter(Boolean).join(', ')
  return String(v).trim()
}

export function joinList(items: string[], locale: Locale): string {
  if (items.length < 2) return items[0] ?? ''
  const and = locale === 'id' ? 'dan' : 'and'
  if (items.length === 2) return `${items[0]} ${and} ${items[1]}`
  return `${items.slice(0, -1).join(', ')}, ${and} ${items[items.length - 1]}`
}

export function fmtInt(n: number, locale: Locale): string {
  return Math.round(n).toLocaleString(locale === 'id' ? 'id-ID' : 'en-GB')
}

/** "8 months" / "2.4 years"; null when there is no figure. */
export function fmtDuration(months: number | null | undefined, locale: Locale, capYears = 5): string | null {
  if (months == null || !isFinite(months)) return null
  const id = locale === 'id'
  if (months > capYears * 12) return id ? `lebih dari ${capYears} tahun` : `over ${capYears} years`
  if (months < 1) return id ? 'kurang dari 1 bulan' : 'under 1 month'
  if (months >= 12) {
    const y = (months / 12).toFixed(1).replace(/\.0$/, '')
    return id ? `${y.replace('.', ',')} tahun` : `${y} year${y === '1' ? '' : 's'}`
  }
  const m = Math.round(months)
  return id ? `${m} bulan` : `${m} month${m === 1 ? '' : 's'}`
}

// ── Scores ──────────────────────────────────────────────────────────────────

export interface ScoreView {
  dimension: Dimension
  label: string
  score: number
}

export function scoreRows(context: DiagnosticContext, locale: Locale): ScoreView[] {
  const s = context.scores as unknown as Record<string, number | undefined>
  return DIMENSIONS
    .filter((d) => typeof s[d] === 'number')
    .map((d) => ({ dimension: d, label: DIM_LABELS[locale][d], score: Math.round(s[d] as number) }))
}

/** What the score band means for the next step, one sentence per band. */
const BAND_ADVICE: Record<Locale, Record<string, string>> = {
  en: {
    Nascent: 'At this level, tidy the data and write the processes down before spending on automation.',
    Initiating: 'At this level, start with one small, supervised automation while the data and processes are being tidied.',
    Developing: 'At this level, a few narrow automations are realistic. A rollout across departments is still too early.',
    Defined: 'At this level, automation can run in several functions at once.',
    Optimising: 'At this level, the foundations are in place and the work is extending automation to more processes.',
  },
  id: {
    Nascent: 'Di level ini, rapikan data dan tuliskan proses dulu sebelum mengeluarkan biaya untuk otomasi.',
    Initiating: 'Di level ini, mulai dari satu otomasi kecil yang diawasi, sambil data dan prosesnya dirapikan.',
    Developing: 'Di level ini, beberapa otomasi berskala kecil sudah realistis. Penerapan di banyak departemen masih terlalu dini.',
    Defined: 'Di level ini, otomasi sudah bisa berjalan di beberapa fungsi sekaligus.',
    Optimising: 'Di level ini, fondasinya sudah ada. Pekerjaannya tinggal memperluas otomasi ke proses lain.',
  },
}

export function scoreSentences(context: DiagnosticContext, company: string, locale: Locale): string {
  const id = locale === 'id'
  const composite = Math.round(context.scores.composite)
  const canonical = context.scores.maturityLevel as string === 'Optimizing' ? 'Optimising' : context.scores.maturityLevel
  const band = MATURITY_BANDS[locale].find((b) => b.level === canonical)
  const level = maturityLevelLabel(canonical, locale)
  const rows = scoreRows(context, locale)
  const min = Math.min(...rows.map((r) => r.score))
  const max = Math.max(...rows.map((r) => r.score))
  const names = (v: number) => joinList(rows.filter((r) => r.score === v).map((r) => r.label), locale)

  const parts = [id
    ? `${company} mendapat skor ${composite} dari 100, level ${level}${band ? ` (${plain(band.range, locale)})` : ''}.`
    : `${company} scores ${composite} out of 100, level ${level}${band ? ` (${plain(band.range, locale)})` : ''}.`]
  if (rows.length > 0) {
    if (min === max) {
      parts.push(id ? `Semua area mendapat skor yang sama (${min}).` : `Every area has the same score (${min}).`)
    } else {
      parts.push(id
        ? `Skor terendah ada di ${names(min)} (${min}), tertinggi di ${names(max)} (${max}).`
        : `The lowest score is in ${names(min)} (${min}), the highest in ${names(max)} (${max}).`)
    }
  }
  const advice = BAND_ADVICE[locale][canonical]
  if (advice) parts.push(advice)
  return parts.join(' ')
}

// ── What the client told us ─────────────────────────────────────────────────

export interface ContextRows {
  rows: { label: string; lines: string[] }[]
  /** Labels of the questions left blank. */
  missing: string[]
}

export function contextRows(context: DiagnosticContext, locale: Locale): ContextRows {
  const id = locale === 'id'
  const q = context.qualitative
  const n = context.quantitative
  // Option labels are our copy and get cleaned; free text is the client's own wording and is quoted as typed.
  const answer = (question: string, v: unknown) => plain(id ? humanizeAnswerId(question, str(v)) : str(v), locale)

  // Hours only when the client gave them per problem: an even split of the total is not something they told us.
  const pains = quantifyPainPoints({
    topPainPoints: q.topPainPoints, painPointHours: q.painPointHours, hoursReclaimedPerYear: null, assumedHourlyRateLocal: null,
  }).map((p) => {
    const hours = formatPainPointHours(p, locale)
    return hours ? `${p.label} (${hours.replace('~', '')})` : p.label
  })

  const automation = n.currentAutomationPct != null && n.targetAutomationPct != null
    ? [id
        ? `${fmtGap(n.currentAutomationPct, locale)} sekarang, target ${fmtGap(n.targetAutomationPct, locale)}`
        : `${fmtGap(n.currentAutomationPct, locale)} today, target ${fmtGap(n.targetAutomationPct, locale)}`]
    : []

  const all: [string, string[]][] = [
    [id ? 'Tujuan utama' : 'Main objective', [str(q.primaryObjective)]],
    [id ? 'Masalah utama' : 'Main problems', pains],
    [id ? 'Kerja manual' : 'Manual work', n.totalManualHoursWeekly != null
      // Without a team size the engine counts one person, so the total is a per-person figure.
      ? [`${fmtInt(n.totalManualHoursWeekly, locale)} ${id ? 'jam' : 'hours'} ${context.teamSizeNeeded ? (id ? 'per orang per minggu' : 'per person per week') : (id ? 'per minggu' : 'a week')}`] : []],
    [id ? 'Pekerjaan yang sudah otomatis' : 'Work already automated', automation],
    [id ? 'Kemampuan AI dan teknis' : 'AI and technical skills', [answer('internal_capability', q.aiCapability)]],
    [id ? 'Cara implementasi' : 'Implementation approach', [answer('preferred_approach', q.implementApproach)]],
    [id ? 'Keselarasan Executive' : 'Leadership alignment', [answer('leadership_alignment', q.leadershipAlignment)]],
    [id ? 'Percobaan AI sebelumnya' : 'Earlier AI attempts', [answer('prior_ai_attempts', q.priorAIAttempts)]],
    [id ? 'Akibat jika ditunda' : 'Consequence of delay', [answer('delay_consequence', q.delayConsequence)]],
    [id ? 'Toleransi terhadap kesalahan' : 'Tolerance for errors', [answer('risk_tolerance', q.errorTolerance)]],
    [id ? 'Lokasi penyimpanan data' : 'Data residency', [answer('data_residency', q.dataResidency)]],
  ]
  // Optional questions: shown when answered, never listed as missing.
  const optional: [string, string[]][] = [
    [id ? 'Sumber resistensi' : 'Sources of resistance', [str(q.resistanceSources)]],
    ['Compliance', [str(q.compliance)]],
    [id ? 'Angka KPI saat ini' : 'Current KPI figures', [str(q.kpiBaseline)]],
    [id ? 'Pemilik proses' : 'Process owner', [answer('process_ownership', q.processOwnership)]],
  ]

  const clean = (list: [string, string[]][]) =>
    list.map(([label, lines]) => ({ label, lines: lines.map((l) => l.trim()).filter(Boolean) }))
  const required = clean(all)
  return {
    rows: [...required, ...clean(optional)].filter((r) => r.lines.length > 0),
    missing: required.filter((r) => r.lines.length === 0).map((r) => r.label),
  }
}

/** Lower-cases a label for use mid-sentence, leaving acronyms ("AI", "KPI") and proper terms alone. */
export function midSentence(label: string): string {
  return /^[A-Z][a-z]/.test(label) && !/^(Executive)/.test(label) ? label[0].toLowerCase() + label.slice(1) : label
}

const INPUT_NAMES: Record<Locale, Record<string, string>> = {
  en: { 'manual hours/week': 'manual hours per week', 'FTE count': 'team size', budget: 'budget' },
  id: { 'manual hours/week': 'jam kerja manual per minggu', 'FTE count': 'jumlah orang di tim', budget: 'anggaran' },
}

/** The inputs that block the figures, in plain words. The budget only blocks reports still priced on the stated budget. */
export function missingFigureInputs(context: DiagnosticContext, locale: Locale): string[] {
  const c = context.calculations
  const keys = [...(c.missingInputs ?? [])].filter((k) => k !== 'budget' || c.investmentBasis !== 'required')
  if (context.teamSizeNeeded && !keys.includes('FTE count')) keys.push('FTE count')
  const names = keys.map((k) => INPUT_NAMES[locale][k] ?? k)
  if (context.quantitative.targetAutomationPct == null) names.push(locale === 'id' ? 'target otomasi' : 'automation target')
  if (context.quantitative.currentAutomationPct == null) names.push(locale === 'id' ? 'tingkat otomasi saat ini' : 'current automation level')
  return names
}

// ── Opportunities ───────────────────────────────────────────────────────────

export function opportunityMeta(o: RankedOpportunity, locale: Locale): string {
  const id = locale === 'id'
  const complexity = id
    ? { low: 'pengerjaan sederhana', medium: 'kerumitan sedang', high: 'pengerjaan rumit' }[o.complexity]
    : { low: 'simple to build', medium: 'medium complexity', high: 'complex to build' }[o.complexity]
  const data = id
    ? { ready: 'data sudah siap', needs_prep: 'data perlu dirapikan dulu', not_ready: 'data belum siap' }[o.dataReadiness]
    : { ready: 'data is ready', needs_prep: 'data needs tidying first', not_ready: 'data is not ready' }[o.dataReadiness]
  return [
    id ? `Hasil pertama sekitar ${o.timeToValueWeeks} minggu` : `First results in about ${o.timeToValueWeeks} weeks`,
    complexity, data,
  ].filter(Boolean).join(', ') + '.'
}

/** Agent copy is stored partly in English; these are the words that show up in an Indonesian report. */
const ID_WORDS: [RegExp, string][] = [
  [/Multiple systems \(CRM, ERP, spreadsheets\)/g, 'CRM, ERP, spreadsheet'],
  [/\bSpreadsheets\b/g, 'spreadsheet'], [/\bDashboards\b/g, 'dashboard'], [/\bWeb forms\b/g, 'formulir web'],
  [/\bMen-triase\b/g, 'Memilah'], [/\bmen-triase\b/g, 'memilah'],
]

export function agentSentence(o: RankedOpportunity, locale: Locale): string | null {
  const a = o.recommendedAgent
  if (!a) return null
  const links = a.integrations.length
    ? (locale === 'id' ? ` Terhubung ke ${a.integrations.join(', ')}.` : ` Connects to ${a.integrations.join(', ')}.`)
    : ''
  const text = plain(`${a.title}: ${a.description}${links}`, locale)
  return locale === 'id' ? ID_WORDS.reduce((s, [from, to]) => s.replace(from, to), text) : text
}

// ── Improvements ────────────────────────────────────────────────────────────

/** Short action per improvement; ids not listed here fall back to the stored text. */
const ACTIONS: Record<Locale, Record<string, string>> = {
  en: {
    'rfi-process': 'Pick the 3 to 5 processes with the most volume. Write down the inputs, outputs and decision rules, then agree on one way of doing each.',
    'rfi-data': 'Bring the data behind the first automation into one place, or connect the systems by API. Check entries when they are typed in, not at month end.',
    'rfi-automation-gap': 'Start with the task that is done most often and has the fewest exceptions. Move to multi-step workflows once it runs without corrections.',
    'rfi-strategy': 'Set 2 or 3 numbers per automation, for example hours saved per week, turnaround time and error rate. Record them before the automation starts.',
    'rfi-people': 'Name one person who owns the automations. Involve them from the first build and keep a short manual so changes do not need outside help.',
    'rfi-governance': 'Set a budget line for automation, decide who approves changes, and review results on a fixed schedule.',
  },
  id: {
    'rfi-process': 'Pilih 3 sampai 5 proses dengan volume terbesar. Tuliskan input, output, dan aturan keputusannya, lalu sepakati satu cara kerja untuk tiap proses.',
    'rfi-data': 'Kumpulkan data untuk otomasi pertama di satu tempat, atau hubungkan sistemnya lewat API. Periksa data saat dimasukkan, bukan saat tutup bulan.',
    'rfi-automation-gap': 'Mulai dari tugas yang paling sering dikerjakan dan paling sedikit pengecualiannya. Lanjut ke alur bertahap setelah tugas itu berjalan tanpa koreksi.',
    'rfi-strategy': 'Tetapkan 2 atau 3 angka per otomasi, misalnya jam yang dihemat per minggu, waktu penyelesaian, dan tingkat kesalahan. Catat angkanya sebelum otomasi berjalan.',
    'rfi-people': 'Tunjuk satu orang sebagai penanggung jawab otomasi. Libatkan dia sejak awal, dan simpan panduan singkat supaya perubahan tidak selalu butuh bantuan luar.',
    'rfi-governance': 'Siapkan pos anggaran untuk otomasi, tentukan siapa yang menyetujui perubahan, dan tinjau hasilnya secara terjadwal.',
  },
}

/** What is different once the action is done, one sentence per stored improvement id. */
const AFTER: Record<Locale, Record<string, string>> = {
  en: {
    'rfi-process': 'Each of those processes has one written way of working that an automation or a new hire can follow.',
    'rfi-data': 'The first automation reads its data from one place, without someone copying it across first.',
    'rfi-strategy': 'Each automation has its own numbers, so you can see which one pays off and which to stop.',
    'rfi-people': 'Someone inside the company can change an automation without waiting for outside help.',
    'rfi-governance': 'The budget and the person who approves changes are known before a project starts.',
  },
  id: {
    'rfi-process': 'Tiap proses itu punya satu cara kerja tertulis yang bisa diikuti otomasi maupun karyawan baru.',
    'rfi-data': 'Otomasi pertama membaca data dari satu tempat, tanpa ada yang menyalin data lebih dulu.',
    'rfi-strategy': 'Tiap otomasi punya angkanya sendiri, jadi kelihatan mana yang berhasil dan mana yang perlu dihentikan.',
    'rfi-people': 'Ada orang internal yang bisa mengubah otomasi tanpa menunggu bantuan luar.',
    'rfi-governance': 'Anggaran dan pihak yang menyetujui perubahan sudah jelas sebelum proyek dimulai.',
  },
}

export interface ImprovementView {
  title: string
  priority: string
  /** The situation today, from the client's own answers. */
  before: string
  after: string
  action: string
}

export function improvementView(item: ImprovementItem, context: DiagnosticContext, locale: Locale): ImprovementView {
  const id = locale === 'id'
  const n = context.quantitative
  let title = item.title
  let before = plain(item.currentState, locale)
  let after = AFTER[locale][item.id] ?? plain(item.after ?? '', locale)
  if (item.id === 'rfi-automation-gap' && n.currentAutomationPct != null && n.targetAutomationPct != null) {
    title = id ? 'Naikkan porsi pekerjaan yang otomatis' : 'Automate a larger share of the work'
    const eff = context.calculations.efficiencyFactor ?? 0.75
    const hours = n.totalManualHoursWeekly != null && !context.teamSizeNeeded
      ? Math.round(n.totalManualHoursWeekly * ((n.targetAutomationPct - n.currentAutomationPct) / 100) * eff) : null
    const total = hours ? fmtInt(n.totalManualHoursWeekly!, locale) : ''
    const [current, target] = [fmtGap(n.currentAutomationPct, locale), fmtGap(n.targetAutomationPct, locale)]
    before = id
      ? `${current} pekerjaan sudah otomatis.${hours ? ` ${total} jam per minggu masih dikerjakan manual.` : ''}`
      : `${current} of the work is automated.${hours ? ` ${total} hours a week are still done by hand.` : ''}`
    after = id
      ? `Target ${target} pekerjaan otomatis.${hours ? ` Sekitar ${fmtInt(hours, locale)} dari ${total} jam itu berpindah ke otomasi.` : ''}`
      : `Target: ${target} of the work automated.${hours ? ` About ${fmtInt(hours, locale)} of those ${total} hours move to automation.` : ''}`
  }
  const priority = id
    ? { high: 'Prioritas tinggi', medium: 'Prioritas sedang', low: 'Prioritas rendah' }[item.priority]
    : { high: 'High priority', medium: 'Medium priority', low: 'Low priority' }[item.priority]
  return {
    title: plain(title, locale),
    priority,
    before: before.charAt(0).toUpperCase() + before.slice(1),
    after,
    action: ACTIONS[locale][item.id] ?? plain(item.recommendedAction, locale),
  }
}

// ── What to do first ────────────────────────────────────────────────────────

export interface Step { title: string; body: string }

export function firstSteps(
  context: DiagnosticContext, improvements: ImprovementItem[], opportunities: RankedOpportunity[], locale: Locale,
): Step[] {
  const id = locale === 'id'
  const steps: Step[] = []
  // The automation gap is the goal itself; the first step is what has to be in place for it.
  const fix = improvements.find((i) => i.id !== 'rfi-automation-gap') ?? improvements[0]
  if (fix) {
    const v = improvementView(fix, context, locale)
    steps.push({ title: v.title, body: v.action })
  }
  const top = opportunities.find((o) => !o.trainingTracks)
  if (top) {
    steps.push({ title: id ? `Jalankan otomasi pertama: ${top.title}` : `Run the first automation: ${top.title}`, body: opportunityMeta(top, locale) })
  }
  const lead = context.qualitative.leadershipAlignment || ''
  if (/No alignment|needs convincing/.test(lead)) {
    steps.push(id
      ? { title: 'Cari satu sponsor di tingkat Executive', body: 'Menurut jawaban Anda, Executive belum sepenuhnya mendukung. Tunjukkan hasil otomasi pertama sebelum meminta anggaran yang lebih besar.' }
      : { title: 'Find one executive sponsor', body: 'Your answers say leadership is not fully on board. Show the result of the first automation before asking for a larger budget.' })
  }
  return steps
}

// ── Money ───────────────────────────────────────────────────────────────────

const UNPRICED_BASIS: Record<Locale, Record<string, string>> = {
  en: {
    per_user: 'priced per user', per_employee: 'priced per employee', per_location: 'priced per outlet', team_size: 'priced by team size',
    transaction_fee: 'fee per transaction', usage: 'priced by usage', quote: 'price on request',
  },
  id: {
    per_user: 'harga per pengguna', per_employee: 'harga per karyawan', per_location: 'harga per outlet', team_size: 'harga menurut ukuran tim',
    transaction_fee: 'biaya per transaksi', usage: 'biaya menurut pemakaian', quote: 'harga lewat sales',
  },
}

/** What the investment leaves out. Stored titles are English, so opportunities are matched back to the localized list. */
export function unpricedSentence(context: DiagnosticContext, locale: Locale): string | null {
  const items: UnpricedItem[] = (context.calculations.requiredInvestment as RequiredInvestment | null | undefined)?.unpriced ?? []
  if (items.length === 0) return null
  const id = locale === 'id'
  const localTitle = (title: string) => {
    const match = context.opportunities.find((o) => o.title === title)
    return (id && match && context.opportunitiesId?.find((o) => o.id === match.id)?.title) || title
  }
  const parts: string[] = []
  const software = items.filter((i) => i.kind === 'software')
    .map((i) => { const b = UNPRICED_BASIS[locale][i.basis ?? '']; return b ? `${i.title} (${b})` : i.title })
  if (software.length) parts.push(software.join(', '))
  if (items.some((i) => i.kind === 'training')) parts.push(id ? 'pelatihan tim' : 'team training')
  const prep = items.filter((i) => i.kind === 'data_prep').map((i) => localTitle(i.title))
  if (prep.length) parts.push(id ? `perapian data untuk ${joinList(prep, locale)}` : `data preparation for ${joinList(prep, locale)}`)
  return id ? `Belum termasuk di angka investasi: ${parts.join('; ')}.` : `Not included in the investment: ${parts.join('; ')}.`
}

export function termsNote(horizonYears: number, discountPct: number, locale: Locale): string {
  return locale === 'id'
    ? `Payback adalah waktu sampai investasi kembali. NPV ${horizonYears} tahun adalah total value dikurangi investasi, dengan uang di tahun-tahun berikutnya dihitung lebih kecil (diskonto ${discountPct}% per tahun). ROI adalah untung bersih dibagi investasi.`
    : `Payback is the time until the investment is recovered. ${horizonYears}-year NPV is total value minus the investment, with money in later years counted for less (${discountPct}% discount a year). ROI is net gain divided by the investment.`
}
