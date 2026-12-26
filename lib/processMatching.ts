/**
 * Finds which library processes (lib/processLibrary.ts) a client is describing, in their own words (ADR-027).
 *
 * `matchProcessesLocally` is the keyword matcher: deterministic, bilingual, runs in the browser, sends nothing
 * anywhere. `validateMatches` is the gate every match goes through whoever produced it: the process must exist and the
 * quote must really be in the answers. Hours are always read here, by code, from the client's own text.
 */
import { PROCESS_LIBRARY, isProcessId, type ProcessId, type ProcessTemplate } from '@/lib/processLibrary'

export type MatchSource = 'pain_points' | 'manual_processes'

export interface ProcessMatch {
  processId: ProcessId
  source: MatchSource
  /** Verbatim text from the answer. */
  quote: string
  /** Verbatim text naming the hours, or null. Code reads the number from it. */
  hoursQuote: string | null
}

export interface MatchAnswers {
  pain_points?: unknown
  manual_processes?: unknown
  pain_point_hours?: unknown
}

/** One process the client described, with every quote that supports it. */
export interface DetectedProcess {
  processId: ProcessId
  evidence: { source: MatchSource; quote: string }[]
  /** Hours per week as the client stated them; null when they did not. */
  statedHours: number | null
  /** Position of the first pain point that names it (0-based); null when only in manual_processes. */
  painIndex: number | null
}

export interface MatchResult {
  processes: DetectedProcess[]
  /** Pain points no process covers, verbatim. */
  unmapped: string[]
}

const MAX_QUOTE = 240

const text = (v: unknown): string => (Array.isArray(v) ? v.join('\n') : typeof v === 'string' ? v : '')
const normalize = (s: string): string => s.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim()

/** One entry per line, numbered item or semicolon: the form asks for one per line, but people paste lists. */
export function splitItems(v: unknown): string[] {
  return text(v)
    .split(/[\n;]+|(?:^|\s)\d{1,2}[.)]\s+/)
    .map((s) => s.replace(/^[\s\-•*]+/, '').trim())
    .filter(Boolean)
}

// A comma between digits is a decimal ("7,5 jam"), not a separator.
const splitClauses = (item: string): string[] =>
  item.split(/,(?!\d)|\.\s+|\s+(?:tapi|tetapi|namun|but|however)\s+/i).map((s) => s.trim()).filter(Boolean)

/** The client says this already works, so it is not a problem to solve. */
const ALREADY_FINE =
  /\b(?:sudah|udah|already|now)\b.{0,25}\b(?:otomatis|automated|automatic|lancar|beres|aman|smooth|works)\b|\b(?:tidak ada|nggak ada|gak ada|no)\s+(?:masalah|kendala|problems?|issues?)\b/i

function hasWord(haystack: string, needle: string): boolean {
  if (needle.length > 4) return haystack.includes(needle)
  return new RegExp(`(^|[^a-z0-9])${needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`).test(haystack)
}

const signalHits = (haystack: string, signal: string): boolean =>
  signal.split('+').every((part) => hasWord(haystack, part))

/** How strongly a clause describes a process: longer, more specific phrases count more. 0 = not at all. */
function scoreClause(clause: string, p: ProcessTemplate): number {
  const hay = normalize(clause)
  if (p.antiSignals.some((s) => signalHits(hay, s))) return 0
  return [...p.signals.en, ...p.signals.id]
    .filter((s) => signalHits(hay, s))
    .reduce((sum, s) => sum + 1 + s.length / 20, 0)
}

function clauseMatches(item: string): { processId: ProcessId; score: number; quote: string }[] {
  const clauses = splitClauses(item)
  const live = clauses.filter((c) => !ALREADY_FINE.test(c))
  const found = new Map<ProcessId, { score: number; quote: string }>()
  for (const clause of live) {
    for (const p of PROCESS_LIBRARY) {
      const score = scoreClause(clause, p)
      if (score <= 0) continue
      const before = found.get(p.id)
      // Quote the whole line, unless part of it says the opposite.
      const quote = live.length === clauses.length ? item : clause
      if (!before || score > before.score) found.set(p.id, { score, quote })
    }
  }
  return [...found].map(([processId, v]) => ({ processId, ...v })).sort((a, b) => b.score - a.score)
}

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

const perWeek = (unit: string): number => (/hari|day|daily/i.test(unit) ? 5 : /bulan|month/i.test(unit) ? 12 / 52 : 1)

/**
 * "~10 jam", "5-10 hrs/week", "20 jam/bulan", "3x seminggu 2 jam", "3 orang masing-masing 4 jam" -> hours per week for
 * the whole team. A range counts as its middle, like the other bands in the report. Null when no amount can be read.
 */
export function readWeeklyHours(s: string): number | null {
  const t = s.toLowerCase()
  const m = t.match(AMOUNT)
  if (!m) return null
  const high = m[2] === 'se' ? 1 : toNumber(m[2])
  let n = m[1] ? (toNumber(m[1]) + high) / 2 : high
  if (m[3].startsWith('m')) n /= 60
  const times = t.match(TIMES)
  const period = t.replace(TIMES, ' ').match(PERIOD)
  if (times) n *= toNumber(times[1]) * perWeek(times[2])
  else if (period) n *= perWeek(period[1] ?? period[2])
  const people = PER_HEAD.test(t) ? t.match(PEOPLE) : null
  if (people) n *= toNumber(people[1])
  return isFinite(n) && n > 0 ? n : null
}

const NOISE = new Set(['the', 'and', 'for', 'with', 'yang', 'dan', 'untuk', 'dari', 'per', 'jam', 'hrs', 'hours', 'week', 'minggu', 'satu'])
const words = (s: string): string[] => normalize(s).split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !NOISE.has(w))

function overlap(a: string, b: string): number {
  const wa = words(a)
  return words(b).filter((w) => wa.some((x) => x === w || (Math.min(x.length, w.length) >= 5 && (x.includes(w) || w.includes(x))))).length
}

/** Give each "label N hours" entry to exactly one detected process, so no hour is counted twice. */
function assignHours(answer: unknown, found: DetectedProcess[]): void {
  const entries = text(answer)
    .split(/[;\n]+|,(?!\d)|(?:^|\s)\d{1,2}[.)]\s+/)
    .map((s) => s.trim())
    .filter((s) => readWeeklyHours(s) !== null)
  const pairs = entries.flatMap((entry, e) => {
    const label = [TIMES, AMOUNT, PERIOD].reduce((l, re) => l.replace(re, ' '), entry)
    const bySignal = new Map(clauseMatches(label).map((m) => [m.processId, m.score]))
    return found.map((p, i) => ({
      e,
      i,
      // Naming the process outright beats merely sharing a word with the quote.
      score: (bySignal.get(p.processId) ?? 0) * 10 + Math.max(0, ...p.evidence.map((ev) => overlap(ev.quote, label))),
    }))
  }).filter((x) => x.score > 0)
  // Entries that fit only one process choose first, so a vaguer entry cannot take their place.
  const options = (e: number) => pairs.filter((x) => x.e === e).length
  const ordered = [...pairs]
  ordered.sort((a, b) => options(a.e) - options(b.e) || b.score - a.score || a.i - b.i)

  const usedEntry = new Set<number>()
  for (const { e, i } of ordered) {
    if (usedEntry.has(e) || found[i].statedHours !== null) continue
    found[i].statedHours = readWeeklyHours(entries[e])
    usedEntry.add(e)
  }
}

/** Turn validated matches into one entry per process, in the order the client raised them. */
export function detectProcesses(matches: ProcessMatch[], answers: MatchAnswers): MatchResult {
  const pains = splitItems(answers.pain_points)
  const byId = new Map<ProcessId, DetectedProcess>()
  for (const m of matches) {
    const quote = normalize(m.quote)
    const at = m.source === 'pain_points'
      ? pains.findIndex((p) => normalize(p).includes(quote) || quote.includes(normalize(p)))
      : -1
    const entry = byId.get(m.processId) ?? { processId: m.processId, evidence: [], statedHours: null, painIndex: null }
    if (!entry.evidence.some((e) => normalize(e.quote) === quote)) entry.evidence.push({ source: m.source, quote: m.quote })
    if (at >= 0) entry.painIndex = entry.painIndex === null ? at : Math.min(entry.painIndex, at)
    if (m.hoursQuote && entry.statedHours === null) entry.statedHours = readWeeklyHours(m.hoursQuote)
    byId.set(m.processId, entry)
  }
  const processes = [...byId.values()].sort((a, b) => (a.painIndex ?? 99) - (b.painIndex ?? 99))
  if (processes.every((p) => p.statedHours === null)) assignHours(answers.pain_point_hours, processes)
  const covered = new Set(matches.filter((m) => m.source === 'pain_points').map((m) => normalize(m.quote)))
  const unmapped = pains.filter((p) => {
    const n = normalize(p)
    return ![...covered].some((q) => n.includes(q) || q.includes(n))
  })
  return { processes, unmapped }
}

/** Drop anything that is not a known process or not really in the client's answers. */
export function validateMatches(raw: unknown, answers: MatchAnswers): ProcessMatch[] {
  if (!Array.isArray(raw)) return []
  const sources: Record<MatchSource, string> = {
    pain_points: normalize(text(answers.pain_points)),
    manual_processes: normalize(text(answers.manual_processes)),
  }
  const hours = normalize(text(answers.pain_point_hours))
  const out: ProcessMatch[] = []
  const usedHours = new Set<string>()
  for (const m of raw.slice(0, 12)) {
    if (!m || typeof m !== 'object') continue
    const { processId, source, quote, hoursQuote } = m as Record<string, unknown>
    if (!isProcessId(processId) || (source !== 'pain_points' && source !== 'manual_processes')) continue
    if (typeof quote !== 'string' || quote.length > MAX_QUOTE * 4) continue
    const q = normalize(quote)
    if (q.length < 4 || !sources[source].includes(q)) continue
    const h = typeof hoursQuote === 'string' ? normalize(hoursQuote) : ''
    const hoursOk = h !== '' && !usedHours.has(h) && hours.includes(h) && readWeeklyHours(h) !== null
    if (hoursOk) usedHours.add(h)
    out.push({ processId, source, quote: quote.trim(), hoursQuote: hoursOk ? (hoursQuote as string).trim() : null })
  }
  return out
}

/** Keyword matcher over both free-text answers. */
export function matchProcessesLocally(answers: MatchAnswers): ProcessMatch[] {
  const matches: ProcessMatch[] = []
  for (const source of ['pain_points', 'manual_processes'] as const) {
    for (const item of splitItems(answers[source])) {
      for (const m of clauseMatches(item)) matches.push({ processId: m.processId, source, quote: m.quote, hoursQuote: null })
    }
  }
  return matches
}
