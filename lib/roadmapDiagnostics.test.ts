import { describe, expect, it } from 'vitest'
import { pickRoadmapDiagnostics, resolveRoadmapPlaceholders } from './roadmapDiagnostics'
import { buildRoadmapPrompt } from './roadmapGeneration'

const context = {
  company: 'Warung Kopi', currency: 'IDR',
  calculations: { hoursReclaimedPerYear: 1316, totalAnnualSavingsLocal: 53249044.8, netPaybackMonths: 5.5, netHorizonROIPercent: 212, roiHorizonYears: 4 },
  quantitative: { currentAutomationPct: 17.5, targetAutomationPct: 60 },
  opportunities: [{ title: 'Stock alerts' }], opportunitiesId: [{ title: 'Peringatan stok' }],
}
const roadmap = (target: string, over: any = {}): any => ({
  id: 'r', title: 'R', createdAt: '', phases: [{ id: 'phase-1', name: 'P', timeframe: 'M1', milestones: [], kpis: [{ id: 'k', label: 'K', target }], ...over }],
})
const target = (text: string, ctx: any = context, locale: 'en' | 'id' = 'id') =>
  resolveRoadmapPlaceholders(roadmap(text), ctx, locale).phases[0].kpis[0].target

describe('resolveRoadmapPlaceholders', () => {
  it('replaces the field names a customer saw with their own figures', () => {
    expect(target('currentAutomationPct (nilai dari jawaban pengguna)')).toBe('17,5%')
    expect(target('calculations.hoursReclaimedPerYear (jam per tahun, sesuai perhitungan)')).toBe('1.316 jam per tahun')
    expect(target('calculations.totalAnnualSavingsLocal', context, 'en')).toMatch(/53,249,045 per year$/)
    expect(target('Reach quantitative.targetAutomationPct% coverage', context, 'en')).toBe('Reach 60% coverage')
    expect(target('calculations.netHorizonROIPercent', context, 'en')).toBe('212% (4-year ROI)')
  })
  it('never shows a field name when the figure is unknown', () => {
    expect(target('calculations.hoursReclaimedPerYear', {})).toBe('Perlu dikonfirmasi')
    expect(target('calculations.somethingNew', context, 'en')).toBe('To be confirmed')
  })
  it('withholds money figures while the team size is unknown', () => {
    expect(target('calculations.totalAnnualSavingsLocal', { ...context, teamSizeNeeded: {} }, 'en')).toBe('To be confirmed')
  })
  it('leaves ordinary targets alone', () => {
    expect(target('5+ workflows (in production)')).toBe('5+ workflows (in production)')
  })
  it('gives a phase without kpis or milestones empty lists', () => {
    const [phase] = resolveRoadmapPlaceholders(roadmap('x', { kpis: undefined, milestones: undefined }), {}, 'en').phases
    expect(phase.kpis).toEqual([]); expect(phase.milestones).toEqual([])
  })
})

describe('roadmap prompt', () => {
  it('carries the figures, and one language of each list', () => {
    const data = buildRoadmapPrompt(context, {}, 'id').split('GROUNDING RULES')[0]
    expect(data).toContain('"hoursReclaimedPerYear": 1316')
    expect(data).toContain('Peringatan stok')
    expect(data).not.toContain('Stock alerts')
  })
  it('passes other shapes through', () => {
    expect(pickRoadmapDiagnostics({ score: 5 }, 'en')).toEqual({ score: 5 })
  })
})

describe('with a real report', () => {
  it('still has its figures after the upgrade step the page runs', async () => {
    const { buildDiagnosticContext, upgradeDiagnosticContext } = await import('@/services/deepDiagnostic')
    const report = buildDiagnosticContext({
      companyName: 'X', currency: 'IDR', industry: 'Manufacturing', company_size: '11-50 employees', fte_count: '6–15 FTEs',
      manual_hours_per_person: '5–10 hours/person/week', automation_current: '10–25%', target_automation: '50–75%', budget_range: '$10k–$50k',
    } as any)
    const upgraded = upgradeDiagnosticContext(report)
    expect(target('calculations.hoursReclaimedPerYear', upgraded)).toMatch(/^[\d.]+ jam per tahun$/)
    expect(target('currentAutomationPct', upgraded)).toMatch(/^[\d,]+%$/)
  })
})
