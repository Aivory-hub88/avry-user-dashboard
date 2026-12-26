import { describe, expect, it } from 'vitest'
import { withoutTeamDependentFigures } from './teamDependentFigures'
import { compactDiagnosticForBlueprint, deriveEstimatedRoiMonths } from './blueprintGeneration'

const base = {
  company: 'PT Uji',
  scores: { composite: 53 },
  calculations: {
    totalAnnualSavingsLocal: 18_450_672, annualLaborSavingsLocal: 15_000_000, paybackMonths: 15,
    threeYearROIPercent: 34, npvHorizonLocal: 3_385_200, hoursReclaimedPerYear: 217, assumedHourlyRateLocal: 40_462,
  },
  opportunities: [{ id: 'a', title: 'Process Automation', estimatedSavingsLocal: 10_543_241, projectedROINote: 'x' }],
}

describe('withoutTeamDependentFigures', () => {
  it('returns the same object when the team size is known', () => {
    expect(withoutTeamDependentFigures(base)).toBe(base)
  })

  it('drops one-person money and return figures when the team size is needed', () => {
    const out: any = withoutTeamDependentFigures({ ...base, teamSizeNeeded: { bands: [] } })
    expect(out.calculations.totalAnnualSavingsLocal).toBeUndefined()
    expect(out.calculations.paybackMonths).toBeUndefined()
    expect(out.calculations.threeYearROIPercent).toBeUndefined()
    expect(out.calculations.npvHorizonLocal).toBeUndefined()
    expect(out.opportunities[0].estimatedSavingsLocal).toBeUndefined()
    expect(out.opportunities[0].title).toBe('Process Automation')
    // Facts that do not depend on team size stay.
    expect(out.calculations.assumedHourlyRateLocal).toBe(40_462)
    expect(base.calculations.totalAnnualSavingsLocal).toBe(18_450_672)
  })

  it('keeps the Blueprint from quoting them', () => {
    const withTeam = { ...base, teamSizeNeeded: { bands: [] } }
    const compact: any = compactDiagnosticForBlueprint(withTeam)
    expect(compact.calculations.totalAnnualSavingsLocal).toBeUndefined()
    expect(compact.calculations.paybackMonths).toBeUndefined()
    expect(compactDiagnosticForBlueprint(base).calculations).toMatchObject({ totalAnnualSavingsLocal: 18_450_672, paybackMonths: 15 })
    expect(deriveEstimatedRoiMonths(base)).toBe(15)
    expect(deriveEstimatedRoiMonths(withTeam)).toBeNull()
    expect(deriveEstimatedRoiMonths({})).toBeNull()
  })
})
