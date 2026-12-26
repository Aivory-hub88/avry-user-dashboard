/**
 * While the team size is unknown the engine assumes one person, so every money and return figure built on labor
 * hours is a one-person figure. The report withholds them (see TeamSizeNeeded); this keeps the PDF, Blueprint and
 * Roadmap from quoting them either, by dropping those fields before any of them is read.
 */
const FIELDS = [
  'annualLaborSavingsLocal', 'annualLaborSavingsIDR', 'annualProcessSavingsLocal', 'annualProcessSavingsIDR',
  'annualSavingsLocal', 'totalAnnualSavingsLocal', 'totalAnnualSavingsIDR', 'totalAnnualSavingsUSD',
  'netAnnualSavingsLocal', 'netAnnualSavingsUSD', 'cumulativeSavingsHorizonLocal', 'cumulativeSavingsHorizonUSD',
  'capacityAvoidanceLocal', 'capacityAvoidanceUSD',
  'paybackMonths', 'netPaybackMonths', 'grossPaybackMonths',
  'threeYearROIPercent', 'netThreeYearROIPercent', 'horizonROIPercent', 'netHorizonROIPercent',
  'grossHorizonROIPercent', 'horizonROIWithCapacityPercent',
  'npv3YearLocal', 'npv3YearUSD', 'npvHorizonLocal', 'npvHorizonUSD',
  'scenarioHorizonNPV', 'scenarioHorizonNPVLocal', 'scenarioHorizonROI', 'scenarioThreeYearROI',
] as const

const OPPORTUNITY_FIELDS = ['estimatedSavingsLocal', 'estimatedSavingsIDR', 'projectedROINote'] as const

/** Returns the context unchanged unless it carries teamSizeNeeded; then a copy without the one-person figures. */
export function withoutTeamDependentFigures<T>(context: T): T {
  const c = context as any
  if (!c || typeof c !== 'object' || !c.teamSizeNeeded) return context

  const calculations: Record<string, unknown> = { ...(c.calculations ?? {}) }
  for (const f of FIELDS) delete calculations[f]

  const strip = (list: unknown) => Array.isArray(list)
    ? list.map(o => {
        if (!o || typeof o !== 'object') return o
        const copy: Record<string, unknown> = { ...(o as Record<string, unknown>) }
        for (const f of OPPORTUNITY_FIELDS) delete copy[f]
        // An hours figure the client gave stays; one divided out of the one-person total does not.
        if (copy.hoursBasis && copy.hoursBasis !== 'stated') delete copy.hoursPerWeek
        return copy
      })
    : list

  const { hoursCoverage: _onePersonCoverage, ...rest } = c
  return { ...rest, calculations, opportunities: strip(c.opportunities), opportunitiesId: strip(c.opportunitiesId) }
}
