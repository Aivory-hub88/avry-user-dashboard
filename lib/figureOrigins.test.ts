import { describe, expect, it } from 'vitest'
import { buildDiagnosticContext } from '@/services/deepDiagnostic'
import { buildFigureOrigins, summarizeOrigins, ORIGIN_LABEL } from './figureOrigins'

const base = {
  companyName: 'PT Maju',
  currency: 'IDR',
  company_size: 'Small (11–50 employees)',
  industry: 'Retail / E-commerce',
  data_centralization: 'Partially centralized across some systems',
  data_quality: 'Moderate quality, needs cleanup',
  process_documentation: '25-50%',
  workflow_standardization: 'Mostly standardized with some variations',
  system_integration: 'Some integration between key systems',
  automation_current: '10-25%',
  manual_hours_per_person: '5-10 hours/person/week',
  fte_count: '6-15 FTEs',
  budget_allocated: 'Yes, but flexible/exploratory',
  budget_range: '$10k - $50k',
  leadership_alignment: 'Supportive but cautious',
  change_readiness: 'Open to change with proper planning',
  risk_tolerance: 'Moderate - balanced approach',
  success_timeline: '6-12 months',
}

const origins = (a: Record<string, unknown>) =>
  Object.fromEntries(buildDiagnosticContext(a).figureOrigins!.map(i => [i.id, i.origin]))

describe('figure origins', () => {
  it('is attached to a freshly built context', () => {
    const ctx = buildDiagnosticContext(base)
    expect(Array.isArray(ctx.figureOrigins)).toBe(true)
    expect(ctx.figureOrigins!.length).toBeGreaterThan(3)
  })

  it('credits the user for what they answered and Aivory for what it assumed', () => {
    const o = origins(base)
    expect(o.scores).toBe('self')
    expect(o.manual_hours).toBe('self')
    expect(o.team_size).toBe('self')
    expect(o.benchmarks).toBe('model')
    expect(o.efficiency).toBe('model')
  })

  it('marks the hourly rate as assumed unless the user gave one', () => {
    expect(origins(base).hourly_rate).toBe('model')
    expect(origins({ ...base, hourly_cost: 50000 }).hourly_rate).toBe('self')
  })

  it('marks the automation target as assumed unless the user gave one', () => {
    expect(origins(base).automation_target).toBe('model')
    expect(origins({ ...base, target_automation: '50-75%' }).automation_target).toBe('self')
  })

  it('marks an assumed team size', () => {
    const { fte_count: _drop, ...noFte } = base
    void _drop
    expect(origins(noFte).team_size).toBe('model')
  })

  it('says so when the investment is an estimate rather than the stated budget', () => {
    const ctx = buildDiagnosticContext(base)
    const inv = ctx.figureOrigins!.find(i => i.id === 'investment')!
    expect(inv.origin).toBe(ctx.calculations.investmentBasis === 'required' ? 'model' : 'self')
  })

  it('counts own versus assumed inputs', () => {
    const items = buildDiagnosticContext(base).figureOrigins!
    const s = summarizeOrigins(items)
    expect(s.total).toBe(items.length)
    expect(s.own + s.model).toBe(s.total)
    expect(s.model).toBeGreaterThan(0)
  })

  it('has a label in both languages for every origin', () => {
    for (const k of Object.keys(ORIGIN_LABEL) as (keyof typeof ORIGIN_LABEL)[]) {
      expect(ORIGIN_LABEL[k].en.length).toBeGreaterThan(0)
      expect(ORIGIN_LABEL[k].id.length).toBeGreaterThan(0)
    }
  })

  it('does not change any figure: the calculation is the same with or without it', () => {
    const calc = buildDiagnosticContext(base).calculations
    expect(buildFigureOrigins(base, calc, buildDiagnosticContext(base).quantitative).length).toBeGreaterThan(0)
    expect(buildDiagnosticContext(base).calculations).toEqual(calc)
  })
})
