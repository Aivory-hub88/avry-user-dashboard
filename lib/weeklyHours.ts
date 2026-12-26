/**
 * Reads the free-text answer to "how many hours a week does your whole team spend on each problem?". Used by the report's
 * cost per problem and by the process engine, so both always arrive at the same hours.
 */

const NUMBER_WORDS: Record<string, number> = {
  setengah: 0.5, half: 0.5, satu: 1, one: 1, an: 1, dua: 2, two: 2, tiga: 3, three: 3, empat: 4, four: 4, lima: 5, five: 5,
  enam: 6, six: 6, tujuh: 7, seven: 7, delapan: 8, eight: 8, sembilan: 9, nine: 9, sepuluh: 10, ten: 10,
}
const NUM = `(?:\\d+(?:[.,]\\d+)?|\\b(?:${Object.keys(NUMBER_WORDS).join('|')})\\b)`
const toNumber = (s: string): number => NUMBER_WORDS[s] ?? parseFloat(s.replace(',', '.'))

// One amount of time: "10 jam", "5-10 hrs", "sejam", "90 menit".
const AMOUNT = new RegExp(`(?:(${NUM})\\s*(?:-|\u2013|to|sampai|hingga|s/d|sd)\\s*)?(${NUM}|\\bse(?=jam\\b))(?:\\s+an)?\\s*(hours?|hrs?|h|jam|j|minutes?|mins?|menit)\\b`, 'i')
const PERIOD = /(?:\/|\bper\s*|\bse|\ba\s+|\btiap\s+|\bsetiap\s+|\beach\s+|\bevery\s+)\s*(hari|day|bulan|month|minggu|pekan|week)\b|\b(daily|monthly)\b/i
const TIMES = new RegExp(`(${NUM})\\s*(?:x|kali|times)\\s*(?:/|per\\s*|se|a\\s+|each\\s+|every\\s+)\\s*(hari|day|bulan|month|minggu|pekan|week)\\b`, 'i')
const PEOPLE = new RegExp(`(${NUM})\\s*(?:orang|people|persons?|staff|staf|karyawan|admins?|employees)\\b`, 'i')
// Only words that say the amount is per head. Without them the amount is the team's, as the question asks.
const PER_HEAD = /masing|\beach\b(?!\s+(?:day|week|month))|(?:\/|\bper\s*|\ba\s+)(?:orang|person|head)|\bapiece\b|(?:orang|people|persons?|staff|staf|karyawan|admins?|employees)\s*(?:x|\u00d7|\*|@)/i

const PERIOD_BEFORE = new RegExp(`(?:${PERIOD.source})[\\s:,~=-]*$`, 'i')
// "dua setengah jam", "2 and a half hours"
const AND_A_HALF = new RegExp(`(${NUM})\\s+(?:and\\s+a\\s+)?(?:setengah|half)\\s+(?=jam\\b|hours?\\b|hrs?\\b)`, 'gi')
const EXTRA_MINUTES = /^\s*(?:dan\s+|and\s+)?(\d+)\s*(?:minutes?|mins?|menit)\b/i

const perWeek = (unit: string): number => (/hari|day|daily/i.test(unit) ? 5 : /bulan|month/i.test(unit) ? 12 / 52 : 1)

/**
 * "~10 jam", "5-10 hrs/week", "20 jam/bulan", "3x seminggu 2 jam", "3 orang masing-masing 4 jam" -> hours per week for
 * the whole team. A range counts as its middle, like the other bands in the report. Null when no amount can be read.
 */
export function readWeeklyHours(s: string): number | null {
  const line = parseHoursLine(s)
  if (line) return line.hours
  const t = s.toLowerCase().replace(AND_A_HALF, (_, n: string) => `${toNumber(n) + 0.5} `)
  const m = t.match(AMOUNT)
  if (!m || m.index == null) return null
  const high = m[2] === 'se' ? 1 : toNumber(m[2])
  const low = m[1] ? toNumber(m[1]) : high
  // "Invoice 2025 - 10 hrs" is a label and an amount, not a range.
  let n = low < high ? (low + high) / 2 : high
  const after = t.slice(m.index + m[0].length)
  if (m[3].startsWith('m')) n /= 60
  else n += Number(after.match(EXTRA_MINUTES)?.[1] ?? 0) / 60

  const times = t.match(TIMES)
  // The period belongs to the amount: behind it, or right in front. "Monthly report 8 hours" is still 8 hours a week.
  const period = times ? null : after.match(PERIOD) ?? t.slice(0, m.index).match(PERIOD_BEFORE)
  if (times) n *= toNumber(times[1]) * perWeek(times[2])
  else if (period?.[1]) n *= perWeek(period[1])
  else if (period?.[2] && after.includes(period[0])) n *= perWeek(period[2])
  const people = PER_HEAD.test(t) ? t.match(PEOPLE) : null
  if (people) n *= toNumber(people[1])
  return isFinite(n) && n > 0 ? n : null
}

/** What the hours are for: the entry without its amounts. */
export function hoursLabel(entry: string): string {
  const line = parseHoursLine(entry)
  if (line) return line.label
  return [AND_A_HALF, TIMES, AMOUNT, PERIOD, PEOPLE, /masing-masing/i].reduce((l, re) => l.replace(re, ' '), entry).replace(/\s+/g, ' ').trim()
}

/** One string per entry, separated by semicolons, line breaks, list numbers or commas. */
export function splitHourEntries(answer: string): string[] {
  const whole = answer.split('\n').map((s) => s.trim()).filter(Boolean)
  if (whole.length > 0 && whole.every((s) => parseHoursLine(s))) return whole
  const lines = answer.split(/[;\n]+|(?:^|\s)\d{1,2}[.)]\s+/).map((s) => s.trim()).filter(Boolean)
  return lines.flatMap(splitCommas).flatMap(splitAnd)
}

/** The number fields write "<problem>: 5 jam/minggu". Whatever the problem text says, the hours are the last number. */
export function parseHoursLine(s: string): { label: string; hours: number } | null {
  const m = s.trim().match(/^(\S.*): (\d+(?:[.,]\d+)?) (?:jam\/minggu|hours\/week)$/)
  const hours = m ? Number(m[2].replace(',', '.')) : 0
  return m && hours > 0 ? { label: m[1], hours } : null
}

// "order 2 jam dan resi 1 jam" is two entries, "1 jam dan 30 menit" is one: every part needs its own label and amount.
function splitAnd(entry: string): string[] {
  const parts = entry.split(/\s+(?:dan|and)\s+/i)
  return parts.every((p) => AMOUNT.test(p) && /[a-z]{2}/i.test(hoursLabel(p))) ? parts : [entry]
}

// "3 people, 4 hours each" and "2 hours, 3 times a week" are one entry; "7,5 jam" is one number.
function splitCommas(line: string): string[] {
  const out: string[] = []
  let open = ''
  for (const part of line.split(/,(?!\d)/).map((s) => s.trim()).filter(Boolean)) {
    if (!AMOUNT.test(part) && TIMES.test(part) && out.length > 0 && !open) out[out.length - 1] += `, ${part}`
    else if (!AMOUNT.test(part) && PEOPLE.test(part)) open = open ? `${open}, ${part}` : part
    else {
      out.push(open ? `${open}, ${part}` : part)
      open = ''
    }
  }
  if (open) out.push(open)
  return out
}
