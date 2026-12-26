/**
 * Compares the figure a user typed in with a roadmap KPI target. Both are free
 * text ("1.316 jam per tahun", "< 2 hours", "Rp 50 juta"), so the text is read
 * for its number, unit and direction. When the two cannot be compared the
 * status is 'none': no status is better than a wrong one.
 */

export type KpiStatus = 'green' | 'yellow' | 'red' | 'none'

/** "1.316" and "1,316" are 1316; "17,5" and "17.5" are 17.5. */
function toNumber(token: string): number {
  const dots = token.split('.').length - 1
  const commas = token.split(',').length - 1
  let decimal = ''
  if (dots && commas) decimal = token.lastIndexOf('.') > token.lastIndexOf(',') ? '.' : ','
  else if (dots + commas === 1 && !/^[1-9]\d{0,2}[.,]\d{3}$/.test(token)) decimal = dots ? '.' : ','
  return Number([...token].map((c) => (c === decimal ? '.' : c === '.' || c === ',' ? '' : c)).join(''))
}

const CURRENCIES: [string, RegExp][] = [
  ['idr', /(?:rp|idr)\.?\s*$/i], ['sgd', /(?:s\$|sgd)\s*$/i], ['usd', /(?:\$|usd)\s*$/i], ['gbp', /(?:£|gbp)\s*$/i], ['eur', /(?:€|eur)\s*$/i],
]

const TIME: [string, string][] = [
  ['second', 'seconds?|detik'], ['minute', 'minutes?|mins?|menit'], ['hour', 'hours?|hrs?|jam'], ['day', 'days?|hari'],
  ['week', 'weeks?|wks?|minggu|pekan'], ['month', 'months?|mos?|bulan|bln'], ['year', 'years?|yrs?|tahun|thn|th'],
]
const timeUnit = (text: string, before: string) => TIME.find(([, words]) => new RegExp(`${before}(?:${words})\\b`, 'i').test(text))?.[0] ?? null

function scaleOf(after: string, currency: string | null): number {
  if (/^\s*(?:k|rb|ribu|thousand)\b/i.test(after)) return 1e3
  if (/^\s*(?:jt|juta|mn|million)\b/i.test(after)) return 1e6
  if (/^\s*(?:miliar|milyar|bn|billion)\b/i.test(after)) return 1e9
  if (/^\s*(?:triliun|trillion)\b/i.test(after)) return 1e12
  // "Rp 2 M" is two miliar, "$2M" is two million.
  if (/^\s*M\b/.test(after)) return currency === 'idr' ? 1e9 : 1e6
  return 1
}

interface Figure { value: number; scale: number; currency: string | null; before: string; after: string }

function figures(text: string): Figure[] {
  const found: Figure[] = []
  for (const m of text.matchAll(/\d+(?:[.,]\d+)*/g)) {
    let before = text.slice(0, m.index)
    const after = text.slice(m.index + m[0].length)
    const negative = /(?:^|\s)[-−]$/.test(before) || /(?:^|\s)[-−]\s*(?:rp|\$|£|€)\.?\s*$/i.test(before)
    if (negative) before = before.replace(/[-−](\D*)$/, '$1')
    const currency = CURRENCIES.find(([, re]) => re.test(before))?.[0] ?? null
    // The 2 in "B2B" or the 3 in "Q3" is not a figure.
    if (!currency && /[a-z]$/i.test(before)) continue
    found.push({ value: toNumber(m[0]) * (negative ? -1 : 1), scale: scaleOf(after, currency), currency, before, after })
  }
  return found
}

interface Reading { low: number; high: number; unit: string | null; period: string | null; before: string; after: string; change: number }

function read(text: string): Reading | null {
  const all = figures(text)
  if (all.length === 0) return null
  const [first, second] = all
  const between = second ? second.before.slice(first.before.length) : ''
  let from = first
  let to = first
  let change = 0
  if (second && (/→|->|\bmenjadi\b/i.test(between) || (/\b(?:from|dari)\s*\D{0,5}$/i.test(first.before) && /\b(?:to|ke|hingga|sampai)\b/i.test(between)))) {
    // "from 17.5% to 60%": the second figure is the target.
    from = to = second
    change = second.value * second.scale - first.value * first.scale
  } else if (second && /^[\d.,]+\s*(?:%|[a-z]+)?\s*(?:[-–—]|to|hingga|sampai|s\/d)\s*(?:rp|idr|usd|\$|£|€)?\.?\s*$/i.test(between)) {
    to = second
  }
  // In "Rp 50-60 juta" the "juta" counts for both figures.
  const low = from.value * (from.scale === 1 ? to.scale : from.scale)
  const high = to.value * to.scale
  const word = to.after.replace(/^\s*\+?\s*(?:k|rb|ribu|thousand|jt|juta|mn|million|miliar|milyar|bn|billion|triliun|trillion|M)\b/, '')
  const unit = /^\s*(?:%|persen\b|percent\b)/i.test(word) ? '%' : from.currency ?? to.currency ?? timeUnit(word, '^\\s*\\+?\\s*')
  return { low, high, unit, period: timeUnit(text, '(?:/|\\bper|\\bsetiap|\\bevery|\\ba|\\beach)\\s*'), before: from.before, after: to.after, change }
}

const MONEY_END = '\\s*(?:rp|idr|usd|s?\\$|£|€)?\\.?\\s*$'
const AT_MOST = new RegExp(`(?:<=?|≤|\\b(?:under|below|less than|fewer than|at most|(?:no|not) more than|within|max(?:imum)?|maks(?:imal|imum)?|maksimal|di bawah|kurang dari|paling lama|paling banyak|tidak lebih dari|(?:turun|reduced?|cut|down)\\s+(?:to|ke|menjadi)))\\.?:?${MONEY_END}`, 'i')
const AT_LEAST = new RegExp(`(?:>=?|≥|\\b(?:over|above|more than|at least|(?:no|not) less than|min(?:imum|imal)?|di atas|lebih dari|paling sedikit|tidak kurang dari))\\.?:?${MONEY_END}`, 'i')
const NOT_LESS = new RegExp(`(?:(?:no|not) less than|tidak kurang dari)${MONEY_END}`, 'i')

/** KPIs where a smaller figure is the better one, unless the label is about the improvement itself. */
const SMALLER_IS_BETTER = /\b(?:payback|balik modal|costs?|expenses?|biaya|errors?|kesalahan|churn|downtime|complaints?|keluhan|defects?|backlog|overdue|late|keterlambatan|tunggakan|(?:response|waiting|wait|lead|cycle|processing|handling|turnaround|resolution) time|waktu (?:respons?|tunggu|proses|pemrosesan|siklus|tanggap|penyelesaian|penanganan)|manual hours|jam (?:kerja )?manual)\b/i
const IMPROVEMENT = /sav(?:ed|ing)|hemat|reduc|decrease|pengurangan|penurunan|berkurang|reclaim|dialihkan|avoid|dihindari|automat|otomasi|resolved|solved|terselesaikan|accuracy|akurasi|detect|deteksi/i

function smallerIsBetter(t: Reading, label: string): boolean {
  if (NOT_LESS.test(t.before)) return false
  if (AT_MOST.test(t.before) || /\b(?:or less|or fewer|atau kurang)\b/i.test(t.after)) return true
  if (AT_LEAST.test(t.before) || /^\s*\+|^\s*%?\s*\+|\b(?:or more|atau lebih)\b/i.test(t.after)) return false
  if (t.change !== 0) return t.change < 0
  if (t.high === 0) return true
  return SMALLER_IS_BETTER.test(label) && !IMPROVEMENT.test(label)
}

export function getKpiStatus(target: string, actual: string | undefined, label = ''): KpiStatus {
  if (!actual || actual.trim() === '') return 'none'
  const t = read(target)
  const a = read(actual)
  if (!t || !a) return 'none'
  // "25 hours per week" says nothing about "1,316 hours per year" without converting it.
  if (a.unit && t.unit && a.unit !== t.unit) return 'none'
  if (a.unit === '%' && !t.unit) return 'none'
  if (a.period && t.period && a.period !== t.period) return 'none'

  if (smallerIsBetter(t, label)) {
    if (a.high <= t.high) return 'green'
    return a.high <= t.high * 2 ? 'yellow' : 'red'
  }
  if (t.low <= 0) return 'none'
  if (a.low >= t.low) return 'green'
  return a.low >= t.low * 0.5 ? 'yellow' : 'red'
}
