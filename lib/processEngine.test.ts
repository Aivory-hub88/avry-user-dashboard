import { beforeEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { PROCESS_LIBRARY, PROCESS_IDS } from './processLibrary'
import { detectProcesses, matchProcessesLocally, splitItems, validateMatches } from './processMatching'
import { readWeeklyHours } from './weeklyHours'
import { allocateProcesses, MAX_PROCESSES } from './processRecommendations'
import { buildProcessIncrements } from './processIncrements'
import { CATALOG_FOR_TESTS, SOFTWARE_BY_PROCESS, selectSoftwareForContext } from './softwareCatalog'
import { withoutTeamDependentFigures } from './teamDependentFigures'
import { buildDiagnosticContext } from '@/services/deepDiagnostic'

beforeEach(() => {
  ;(globalThis as any).localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} }
})

type Case = {
  id: string
  answers: Record<string, any>
  gold: { processes: string[]; forbidden: string[]; hours: Record<string, number>; unmapped: number }
}
// The cases the vocabulary was tuned on: a regression guard, NOT a measure of accuracy (ADR-027 §8 has that).
const CASES: Case[] = fs.readFileSync(path.join(__dirname, 'processMatching.cases.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
const base = {
  companyName: 'PT Contoh', currency: 'IDR — Indonesian Rupiah (Rp)', operating_country: 'Indonesia',
  automation_current: '10-25%', target_automation: '50-75%', process_documentation: '25-50%',
}
const build = (answers: Record<string, any>, processEngine = true) =>
  buildDiagnosticContext({ ...base, ...answers }, { scenarioOnly: true, processEngine })
const detect = (answers: Record<string, any>) => detectProcesses(validateMatches(matchProcessesLocally(answers), answers), answers)

describe('process library', () => {
  it('has one complete entry per id', () => {
    expect(PROCESS_LIBRARY.map((p) => p.id)).toEqual([...PROCESS_IDS])
    for (const p of PROCESS_LIBRARY) {
      expect(p.title.en && p.title.id && p.automates.en && p.automates.id, p.id).toBeTruthy()
      expect(p.signals.en.length && p.signals.id.length, p.id).toBeGreaterThan(0)
      expect(p.setupHours, p.id).toBeGreaterThan(0)
    }
  })
  it('maps software to products that exist', () => {
    const names = new Set(CATALOG_FOR_TESTS.map((c) => c.name))
    for (const name of Object.keys(SOFTWARE_BY_PROCESS)) expect(names.has(name), name).toBe(true)
  })
})

describe('local matcher', () => {
  it.each(CASES.map((c) => [c.id, c] as const))('%s', (_id, c) => {
    const r = detect(c.answers)
    const ids = r.processes.map((p) => p.processId as string)
    expect(ids).toEqual(expect.arrayContaining(c.gold.processes))
    expect(ids.filter((i) => c.gold.forbidden.includes(i))).toEqual([])
    for (const [id, h] of Object.entries(c.gold.hours)) expect(r.processes.find((p) => p.processId === id)?.statedHours, id).toBe(h)
    expect(r.unmapped).toHaveLength(c.gold.unmapped)
  })
  it('reads hours per week from the units people write', () => {
    expect(readWeeklyHours('rekap 7,5 jam')).toBe(7.5)
    expect(readWeeklyHours('invoice ~10 hrs/week')).toBe(10)
    expect(readWeeklyHours('SPT 26 jam/bulan')).toBe(6)
    expect(readWeeklyHours('balas chat 2 jam per hari')).toBe(10)
    expect(readWeeklyHours('300 orang')).toBeNull()
  })
  it('splits lines, numbered lists and semicolons, but not decimals', () => {
    expect(splitItems('1. satu 2. dua\ntiga; empat')).toEqual(['satu', 'dua', 'tiga', 'empat'])
  })
})

describe('validateMatches', () => {
  const answers = { pain_points: 'Penagihan  masih manual', manual_processes: 'Ketik invoice', pain_point_hours: 'penagihan 12 jam' }
  const ok = { processId: 'fin_invoicing', source: 'pain_points', quote: 'penagihan masih manual', hoursQuote: 'penagihan 12 jam' }
  it('keeps a real quote', () => expect(validateMatches([ok], answers)).toHaveLength(1))
  it('drops unknown processes, invented quotes and quotes from the wrong answer', () => {
    expect(validateMatches([{ ...ok, processId: 'fin_magic' }], answers)).toEqual([])
    expect(validateMatches([{ ...ok, quote: 'stok sering habis' }], answers)).toEqual([])
    expect(validateMatches([{ ...ok, source: 'manual_processes' }], answers)).toEqual([])
    expect(validateMatches('nope', answers)).toEqual([])
  })
  it('keeps the match but not hours that are invented or used twice', () => {
    expect(validateMatches([{ ...ok, hoursQuote: '99 jam' }], answers)[0].hoursQuote).toBeNull()
    const two = validateMatches([ok, { ...ok, processId: 'x_approvals' }], answers)
    expect(two.map((m) => m.hoursQuote)).toEqual(['penagihan 12 jam', null])
  })
})

describe('hours and savings', () => {
  const scores = { data: 60, process: 60 }
  const p = (processId: any, statedHours: number | null, painIndex: number | null = 0) => ({ processId, statedHours, painIndex, evidence: [] })

  it('uses stated hours as they are and leaves the others blank', () => {
    const a = allocateProcesses([p('sales_quotation', 15), p('sales_lead_followup', null, 1)], 75, scores)
    expect(a.processes.map((x) => [x.processId, x.hoursPerWeek, x.hoursBasis])).toEqual([
      ['sales_quotation', 15, 'stated'], ['sales_lead_followup', null, 'unknown'],
    ])
    expect(a.coverage).toEqual({ totalWeekly: 75, mappedWeekly: 15 })
  })
  it('scales down hours that exceed the team total', () => {
    const a = allocateProcesses([p('fin_invoicing', 30), p('fin_payables', 10, 1)], 20, scores)
    expect(a.statedExceedsTotal).toBe(true)
    expect(a.processes.map((x) => x.hoursPerWeek)).toEqual([15, 5])
  })
  it('divides the total by impact only when no hours were given', () => {
    const a = allocateProcesses([p('fin_invoicing', null), p('x_approvals', null, 1)], 40, scores)
    expect(a.processes.every((x) => x.hoursBasis === 'split_estimate')).toBe(true)
    expect(a.coverage!.mappedWeekly).toBeCloseTo(40, 9)
  })

  it.each(CASES.map((c) => [c.id, c] as const))('%s: parts never exceed the total, in both languages', (_id, c) => {
    const x = build(c.answers)
    const total = x.calculations.totalAnnualSavingsLocal!
    for (const list of [x.opportunities, x.opportunitiesId!]) {
      const parts = list.filter((o) => !o.trainingTracks)
      expect(parts.length).toBeGreaterThan(0)
      expect(parts.length).toBeLessThanOrEqual(MAX_PROCESSES)
      expect(parts.reduce((s, o) => s + (o.estimatedSavingsLocal ?? 0), 0)).toBeLessThanOrEqual(total * 1.000001)
    }
    expect(x.opportunities.map((o) => o.id)).toEqual(x.opportunitiesId!.map((o) => o.id))
    // The card shows a share of hours next to the money: both must say the same thing.
    const inc = buildProcessIncrements(x.opportunities, x.calculations, x.quantitative)
    for (const o of x.opportunities.filter((o) => o.estimatedSavingsLocal)) {
      expect(inc.byId[o.id].sharePct / 100).toBeCloseTo(o.estimatedSavingsLocal! / total, 6)
    }
  })

  it('withholds hours divided out of an assumed one-person team', () => {
    const c = CASES.find((c) => c.id === 'dd-03')!
    const x = withoutTeamDependentFigures(buildDiagnosticContext({ ...base, ...c.answers, fte_count: 'Not sure' }, { processEngine: true }))
    expect(x.teamSizeNeeded).toBeTruthy()
    expect(x.hoursCoverage).toBeUndefined()
    expect(x.opportunities.some((o) => o.hoursPerWeek != null || o.estimatedSavingsLocal != null)).toBe(false)
  })
})

describe('report', () => {
  it.each(CASES.map((c) => [c.id, c] as const))('%s: scores and total savings are the same as the original engine', (_id, c) => {
    const [a, b] = [build(c.answers), build(c.answers, false)]
    expect(a.scores).toEqual(b.scores)
    expect(a.calculations.totalAnnualSavingsUSD).toBe(b.calculations.totalAnnualSavingsUSD)
    expect(b.opportunityEngine).toBeUndefined()
    expect(b.opportunities.some((o) => o.processId)).toBe(false)
  })
  it.each(CASES.map((c) => [c.id, c] as const))('%s: software does not depend on the language', (_id, c) => {
    const x = build(c.answers)
    const names = (list: { title: string }[]) => selectSoftwareForContext(x, list.map((o) => o.title), 'IDR').map((s) => s.name)
    expect(names(x.opportunities)).toEqual(names(x.opportunitiesId!))
  })
  it('falls back to the original engine when nothing is recognised', () => {
    const x = build({ pain_points: 'Ayam sakit', manual_processes: 'Entahlah', priority_areas: ['Other'] })
    expect(x.opportunityEngine).toBeUndefined()
    expect(x.opportunities.length).toBeGreaterThan(0)
  })
  it('is off by default', () => {
    expect(buildDiagnosticContext({ ...base, ...CASES[0].answers }, { scenarioOnly: true }).opportunityEngine).toBeUndefined()
  })
  it('flags hours that add up to more than the team total', () => {
    const x = build({ ...CASES[0].answers, fte_count: '1-5 FTEs', manual_hours_per_person: '2-5 hours/person/week' })
    expect(x.contradictions!.some((c) => c.id === 'pain_hours_vs_total')).toBe(true)
  })
})
