import { describe, expect, it } from 'vitest'
import { quantifyPainPoints } from './bottleneckQuantification'
import { hoursFieldValues, isHoursPerProblem, readHoursField, writeHoursPerProblem } from './hoursPerProblem'
import { detectProcesses, matchProcessesLocally } from './processMatching'

const report = (pains: string, hours: string) =>
  quantifyPainPoints({ topPainPoints: pains, painPointHours: hours, hoursReclaimedPerYear: 520, assumedHourlyRateLocal: 100 }).map((p) => p.hoursPerWeek)

describe('one number per problem', () => {
  // Text that would fool a reader of free text: amounts, commas, people, periods and colons inside the problem itself.
  const tricky = ['Lembur 3 jam tiap hari, 4 orang x 2 jam', 'Stok beda: gudang dan toko', 'Harga gula nggak stabil', 'Monthly report takes 2 days']
  it('the report reads back exactly what was typed, whatever the problem says', () => {
    for (const locale of ['id', 'en'] as const) {
      const a = writeHoursPerProblem(tricky, ['10', '7,5', '', '0.5'], locale)
      expect(isHoursPerProblem(a)).toBe(true)
      expect(report(tricky.join('\n'), a)).toEqual([10, 7.5, null, 0.5])
      expect(hoursFieldValues(tricky, a, 'id')).toEqual(['10', '7,5', '', '0,5'])
    }
  })
  it('one filled field stays with its own problem', () => {
    expect(report('Rekap stok\nPenagihan telat', writeHoursPerProblem(['Rekap stok', 'Penagihan telat'], ['', '4'], 'id'))).toEqual([null, 4])
  })
  it('reads the fields', () => {
    expect(['', ' ', '0', '10', '7,5', '7.5'].map(readHoursField)).toEqual([null, null, null, 10, 7.5, 7.5])
    for (const v of ['2 jam', '-3', '5-10', '1e9', '99999', 'x']) expect(readHoursField(v)).toBeNaN()
  })
  it('an older text answer is still read, and prefills only what it names', () => {
    const old = 'rekap 2 jam per hari; telepon 4 jam'
    expect(isHoursPerProblem(old)).toBe(false)
    expect(hoursFieldValues(['Rekap stok', 'Harga naik'], old, 'id')).toEqual(['10', ''])
    expect(hoursFieldValues(['Rekap stok'], undefined, 'id')).toEqual([''])
  })
  it('a reworded problem loses its hours instead of passing them on', () => {
    const a = writeHoursPerProblem(['Rekap stok', 'Penagihan telat'], ['3', '4'], 'id')
    expect(hoursFieldValues(['Mesin rusak', 'Penagihan telat'], a, 'id')).toEqual(['', '4'])
  })
})

describe('the process engine', () => {
  const hoursOf = (pains: string, hours: string, matches = matchProcessesLocally({ pain_points: pains })) =>
    Object.fromEntries(detectProcesses(matches, { pain_points: pains, pain_point_hours: hours }).processes.map((p) => [p.processId, p.statedHours]))

  it('takes the hours from the problem it quotes, not from a matcher', () => {
    const pains = 'Penagihan masih manual\nMesin penagihan rusak'
    const quote = { source: 'pain_points' as const, quote: 'Penagihan masih manual' }
    const a = writeHoursPerProblem(pains.split('\n'), ['6', '9'], 'id')
    expect(hoursOf(pains, a, [{ processId: 'fin_invoicing', ...quote, hoursQuote: 'Mesin penagihan rusak: 9 jam/minggu' }])).toEqual({ fin_invoicing: 6 })
  })
  it('never counts one field for two processes', () => {
    const pains = 'Penagihan dan rekrutmen berantakan'
    const m = (processId: 'fin_invoicing' | 'hr_recruiting', quote: string) => ({ processId, source: 'pain_points' as const, quote, hoursQuote: null })
    const h = hoursOf(pains, `${pains}: 8 jam/minggu`, [m('fin_invoicing', 'Penagihan'), m('hr_recruiting', 'rekrutmen berantakan')])
    expect(Object.values(h).filter((v) => v !== null)).toEqual([8])
  })
})
