/**
 * Scores the AI matcher on the synthetic cases (ADR-027 §8), with the same validation and hour reading the report uses.
 * Skipped unless told where the cases and raw results are:
 *   EVAL_DIR=<AVRY-V2-Main>/evals/deep-diagnostic-processes EVAL_RESULTS=results/<model>.json npx vitest --run lib/processExtraction.eval.test.ts
 */
import fs from 'node:fs'
import path from 'node:path'
import { expect, it } from 'vitest'
import { detectProcesses, matchProcessesLocally, validateMatches, type ProcessMatch } from './processMatching'

const dir = process.env.EVAL_DIR
const pct = (a: number, b: number) => (b ? `${a}/${b} (${Math.round((100 * a) / b)}%)` : 'n/a')

it.skipIf(!dir)('scores the matcher', () => {
  const file = process.env.EVAL_RESULTS
  const results: { set: string; id: string; run: number; matches?: ProcessMatch[]; error?: string }[] | null =
    file ? JSON.parse(fs.readFileSync(path.join(dir!, file), 'utf8')).results : null
  for (const set of ['cases', 'holdout', 'holdout-2', 'holdout-3', 'holdout-4', 'holdout-5', 'holdout-6']) {
    const cases = fs.readFileSync(path.join(dir!, `${set}.jsonl`), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
    const s = { expected: 0, hit: 0, shown: 0, forbidden: 0, quotes: 0, realQuotes: 0, hours: 0, hoursOk: 0, hoursExtra: 0, unmappedOk: 0, errors: 0, n: 0 }
    const notes: string[] = []
    for (const c of cases) {
      const rows = results ? results.filter((r) => r.set === set && r.id === c.id) : [{ run: 0, matches: matchProcessesLocally(c.answers) }]
      for (const r of rows) {
        s.n++
        if (!r.matches) { s.errors++; s.expected += c.gold.processes.length; continue }
        const valid = validateMatches(r.matches, c.answers)
        const found = detectProcesses(valid, c.answers)
        const ids = found.processes.map((p) => p.processId as string)
        const extra = ids.filter((i) => !c.gold.processes.includes(i))
        const missed = c.gold.processes.filter((i: string) => !ids.includes(i))
        const wrongHours = Object.entries(c.gold.hours as Record<string, number>).filter(([id, h]) => {
          const got = found.processes.find((p) => p.processId === id)?.statedHours
          return got == null || Math.abs(got - h) > 0.05
        })
        s.expected += c.gold.processes.length
        s.hit += c.gold.processes.length - missed.length
        s.shown += ids.length
        s.forbidden += ids.filter((i) => c.gold.forbidden.includes(i)).length
        s.quotes += r.matches.length
        s.realQuotes += valid.length
        s.hours += Object.keys(c.gold.hours).length
        s.hoursOk += Object.keys(c.gold.hours).length - wrongHours.length
        // Hours the client did not give to this process are as wrong as missing ones.
        const inventedHours = found.processes.filter((p) => p.statedHours !== null && !(p.processId in c.gold.hours)).map((p) => p.processId)
        s.hoursExtra += inventedHours.length
        s.unmappedOk += found.unmapped.length === c.gold.unmapped ? 1 : 0
        if (missed.length || extra.length || wrongHours.length || inventedHours.length) {
          notes.push(`  ${c.id}#${r.run} missed=[${missed}] extra=[${extra}] hours=[${wrongHours.map(([i]) => i)}] hoursInvented=[${inventedHours}]`)
        }
      }
    }
    console.log([
      `${set}: ${s.n} replies, ${s.errors} errors`,
      `  found ${pct(s.hit, s.expected)} | precise ${pct(s.hit, s.shown)} | forbidden ${s.forbidden}`,
      `  quotes real ${pct(s.realQuotes, s.quotes)} | hours ${pct(s.hoursOk, s.hours)}, invented ${s.hoursExtra} | unmapped count ${pct(s.unmappedOk, s.n)}`,
      ...notes,
    ].join('\n'))
    expect(s.n).toBeGreaterThan(0)
  }
})
