/**
 * The hours question asks for one number per problem. The answer is still stored as text, one line per problem
 * ("Penagihan manual: 5 jam/minggu"), so everything that reads the older free-text answers keeps working.
 */
import { quantifyPainPoints } from '@/lib/bottleneckQuantification'
import { parseHoursLine } from '@/lib/weeklyHours'

const MAX_HOURS = 9999
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim()

const parseLines = (answer: string) => answer.split('\n').map((l) => parseHoursLine(l.trim()))

/** True when the answer came from the number fields, not from the older text box. */
export function isHoursPerProblem(answer: unknown): answer is string {
  return typeof answer === 'string' && answer.trim() !== '' && parseLines(answer.trim()).every(Boolean)
}

/** "10" or "7,5" -> hours. Null for an empty field or 0, NaN for anything that is not a usable number. */
export function readHoursField(value: string): number | null {
  const v = value.trim()
  if (!v) return null
  if (!/^\d+(?:[.,]\d+)?$/.test(v)) return NaN
  const n = Number(v.replace(',', '.'))
  return n === 0 ? null : n > MAX_HOURS ? NaN : n
}

export function writeHoursPerProblem(problems: string[], values: string[], locale: 'en' | 'id'): string {
  return problems.flatMap((p, i) => {
    const n = readHoursField(values[i] ?? '')
    if (n === null || Number.isNaN(n)) return []
    return [`${oneLine(p)}: ${locale === 'id' ? String(n).replace('.', ',') + ' jam/minggu' : `${n} hours/week`}`]
  }).join('\n')
}

/** What to show in the fields for an earlier answer. Older free text fills only the problems it clearly names. */
export function hoursFieldValues(problems: string[], answer: unknown, locale: 'en' | 'id'): string[] {
  const text = typeof answer === 'string' ? answer.trim() : ''
  const show = (n: number | null | undefined) => {
    const r = n ? String(Math.round(n * 100) / 100) : ''
    return locale === 'id' ? r.replace('.', ',') : r
  }
  if (!text) return problems.map(() => '')
  if (isHoursPerProblem(text)) {
    const lines = parseLines(text)
    return problems.map((p) => show(lines.find((l) => same(l!.label, oneLine(p)))?.hours))
  }
  const found = quantifyPainPoints({ topPainPoints: problems.join('\n'), painPointHours: text, hoursReclaimedPerYear: null, assumedHourlyRateLocal: null })
  return problems.map((_, i) => (found.length === problems.length ? show(found[i].hoursPerWeek) : ''))
}
