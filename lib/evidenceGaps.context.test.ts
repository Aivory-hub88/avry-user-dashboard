import { describe, expect, it } from 'vitest'
import { buildDiagnosticContext } from '@/services/deepDiagnostic'
import { profileTable } from './spreadsheetQuality'

const answers = {
  companyName: 'PT Maju', currency: 'IDR',
  company_size: 'Small (11–50 employees)', industry: 'Retail / E-commerce',
  data_centralization: 'Partially centralized across some systems', data_quality: 'Moderate quality, needs cleanup',
  process_documentation: '75-100%', workflow_standardization: 'Mostly standardized with some variations',
  system_integration: 'Some integration between key systems', automation_current: '10-25%',
  manual_hours_per_person: '5-10 hours/person/week', fte_count: '6-15 FTEs',
  budget_allocated: 'Yes, but flexible/exploratory', budget_range: '$10k - $50k',
  leadership_alignment: 'Supportive but cautious', change_readiness: 'Open to change with proper planning',
  risk_tolerance: 'Moderate - balanced approach', success_timeline: '6-12 months',
}

describe('evidence gaps in a built context', () => {
  it('lists gaps for a bare run and shrinks when evidence is attached', () => {
    const bare = buildDiagnosticContext(answers).evidenceGaps!.map(g => g.id)
    expect(bare).toContain('data')
    expect(bare).toContain('sop')
    expect(bare).toContain('profile')

    const sheet = profileTable([['date', 'v'], ['2026-12-05', '1']], new Date(Date.UTC(2026, 11, 6)))
    const rich = buildDiagnosticContext(answers, { spreadsheetQuality: sheet, hasDocument: true, hasWebsite: true }).evidenceGaps!.map(g => g.id)
    expect(rich).not.toContain('data')
    expect(rich).not.toContain('sop')
    expect(rich).not.toContain('profile')
  })

  it('leaves scores untouched whatever evidence is attached', () => {
    const a = buildDiagnosticContext(answers)
    const b = buildDiagnosticContext(answers, { hasDocument: true, hasWebsite: true })
    expect(b.scores).toEqual(a.scores)
    expect(b.calculations).toEqual(a.calculations)
  })
})
