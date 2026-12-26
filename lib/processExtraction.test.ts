import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/deployAuth', () => ({ authedFetch: vi.fn() }))
import { authedFetch } from '@/lib/deployAuth'
import { fetchProcessMatches } from './processExtraction'
import { processEngineMode } from './processEngineMode'
import { buildDiagnosticContext } from '@/services/deepDiagnostic'

const answers = { pain_points: 'Klien lupa bayar\nMesin rusak', manual_processes: 'Tulis nota', pain_point_hours: 'lupa bayar 6 jam' }
const match = { processId: 'fin_invoicing', source: 'pain_points', quote: 'Klien lupa bayar', hoursQuote: 'lupa bayar 6 jam' }
const reply = (body: unknown, ok = true) => vi.mocked(authedFetch).mockResolvedValue({ ok, json: async () => body } as never)

beforeEach(() => {
  ;(globalThis as any).localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} }
})

describe('fetchProcessMatches', () => {
  it('returns checked matches and sends only the three free-text answers', async () => {
    reply({ matches: [match, { ...match, processId: 'ops_inventory', quote: 'stok habis' }] })
    expect(await fetchProcessMatches({ ...answers, companyName: 'PT Rahasia' } as never)).toEqual([match])
    const body = JSON.parse(vi.mocked(authedFetch).mock.lastCall![1]!.body as string)
    expect(Object.keys(body).sort()).toEqual(['manual_processes', 'pain_point_hours', 'pain_points'])
  })
  it('tells "nothing matches" apart from "could not answer"', async () => {
    reply({ matches: [] })
    expect(await fetchProcessMatches(answers)).toEqual([])
    reply({ matches: [{ ...match, quote: 'karangan model' }] })
    expect(await fetchProcessMatches(answers)).toBeNull()
    reply({ message: 'x' }, false)
    expect(await fetchProcessMatches(answers)).toBeNull()
    vi.mocked(authedFetch).mockRejectedValue(new Error('timeout'))
    expect(await fetchProcessMatches(answers)).toBeNull()
  })
})

describe('report with AI matches', () => {
  const full = { companyName: 'PT Contoh', currency: 'IDR — Indonesian Rupiah (Rp)', fte_count: '6-15 FTEs', manual_hours_per_person: '5-10 hours/person/week', ...answers }
  const build = (extras: object) => buildDiagnosticContext(full as never, { scenarioOnly: true, ...extras })

  it('uses them instead of the keyword matcher, with the hours read from the quote', () => {
    const x = build({ processEngine: true, processMatches: [match] })
    expect(x.processMatchSource).toBe('ai')
    expect(x.opportunities[0]).toMatchObject({ processId: 'fin_invoicing', hoursPerWeek: 6, hoursBasis: 'stated' })
    expect(x.unmappedPains).toEqual(['Mesin rusak'])
  })
  it('checks them again, so invented text cannot reach a report', () => {
    const x = build({ processEngine: true, processMatches: [{ ...match, quote: 'karangan' }] })
    expect(x.opportunityEngine).toBeUndefined()
  })
  it('ignores them while the engine is off', () => {
    const x = build({ processMatches: [match] })
    expect(x.opportunityEngine).toBeUndefined()
    expect(x.opportunities).toEqual(build({}).opportunities)
  })
})

it('any value other than shadow or v1 means off', () => {
  expect(['v1', 'shadow', 'V1', 'true', '', undefined].map((v) => processEngineMode(v ?? 'x'))).toEqual(['v1', 'shadow', 'off', 'off', 'off', 'off'])
})
