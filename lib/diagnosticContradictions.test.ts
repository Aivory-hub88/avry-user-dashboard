import { describe, expect, it } from 'vitest'
import { DEEP_DIAGNOSTIC_PHASES } from '@/constants/deepDiagnosticQuestions'
import { detectContradictions, contradictionText } from './diagnosticContradictions'

const ids = (a: Record<string, unknown>) => detectContradictions(a).map(c => c.id)

// Every option string a rule matches on must still exist in the question set.
const optionsOf = (qid: string) =>
  DEEP_DIAGNOSTIC_PHASES.flatMap(p => p.questions).find(q => q.id === qid)?.options ?? []
const anyOption = (qid: string, needle: string) => optionsOf(qid).some(o => o.includes(needle))

describe('detectContradictions', () => {
  it('finds nothing in consistent or empty answers', () => {
    expect(detectContradictions(undefined)).toEqual([])
    expect(detectContradictions({})).toEqual([])
    expect(ids({
      data_centralization: 'Partially centralized across some systems',
      data_quality: 'Moderate quality, needs cleanup',
      workflow_standardization: 'Some standardization, mostly ad-hoc',
      process_documentation: '0-25%',
      automation_current: '10-25%',
      target_automation: '50-75%',
    })).toEqual([])
  })

  it('flags centralized data that is captured as chat photos, from a string or a list', () => {
    const base = { data_centralization: 'Fully centralized in a data warehouse/lake' }
    expect(ids({ ...base, data_capture_method: ['Written notes photographed and sent via WhatsApp/chat, with no structured re-entry'] })).toContain('central_vs_capture')
    expect(ids({ ...base, data_capture_method: 'No systematic record — relies on memory' })).toContain('central_vs_capture')
    expect(ids({ ...base, data_capture_method: ['Directly into a digital system (form/app/POS) at the point of work'] })).not.toContain('central_vs_capture')
  })

  it('flags fully centralized data whose only infrastructure is spreadsheets', () => {
    const base = { data_centralization: 'Fully centralized in a data warehouse/lake' }
    expect(ids({ ...base, data_infrastructure: ['Spreadsheets / manual files'] })).toContain('central_vs_sheets')
    expect(ids({ ...base, data_infrastructure: ['Spreadsheets / manual files', 'Databases (SQL / NoSQL)'] })).not.toContain('central_vs_sheets')
  })

  it('flags no centralization next to a warehouse or platform', () => {
    expect(ids({ data_centralization: 'No centralization', data_infrastructure: ['Data warehouse or data lake'] })).toContain('nocentral_vs_platform')
  })

  it('treats high data quality with manual capture as worth checking, not a conflict', () => {
    const r = detectContradictions({ data_quality: 'High quality, clean, and consistent', data_capture_method: ['Written on paper/notebook, then re-entered into a system later'] })
    expect(r.map(c => c.id)).toEqual(['quality_vs_capture'])
    expect(r[0].kind).toBe('check')
  })

  it('flags standardized workflows with almost no documentation', () => {
    expect(ids({ workflow_standardization: 'Fully standardized with clear procedures', process_documentation: '0-25%' })).toContain('standardized_vs_documented')
    expect(ids({ workflow_standardization: 'Fully standardized with clear procedures', process_documentation: '75-100%' })).toEqual([])
  })

  it('compares automation bands, not strings', () => {
    expect(ids({ automation_current: '50-75%', target_automation: '25-50%' })).toContain('target_below_current')
    expect(ids({ automation_current: '50-75%', target_automation: '10-25%' })).toContain('target_below_current')
    expect(ids({ automation_current: '25-50%', target_automation: '50-75%' })).not.toContain('target_below_current')
    expect(ids({ automation_current: '10–25%', target_automation: '90%+' })).not.toContain('target_below_current')
    expect(ids({ system_integration: 'No integration', automation_current: '50-75%' })).toContain('nointegration_vs_automation')
    expect(ids({ system_integration: 'Fully integrated with APIs and automation', automation_current: '0-10%' })).toContain('integrated_vs_automation')
  })

  it('catches a formal time-tracking claim next to "Not sure"', () => {
    expect(ids({ estimate_basis: 'Formal time-tracking system', manual_hours_per_person: 'Not sure' })).toContain('tracked_vs_not_sure')
    expect(ids({ estimate_basis: 'Rough estimate / gut feel', manual_hours_per_person: 'Not sure' })).toEqual([])
  })

  it('catches company size against the FTE count', () => {
    expect(ids({ company_size: 'Micro (2–10 employees)', fte_count: 'Over 200 FTEs' })).toContain('size_vs_fte')
    expect(ids({ company_size: 'Medium (51–250 employees)', fte_count: 'Over 200 FTEs' })).toEqual([])
  })

  it('catches budget, leadership and governance conflicts', () => {
    expect(ids({ budget_allocated: 'No budget currently', budget_range: '$10k - $50k' })).toContain('nobudget_vs_range')
    expect(ids({ budget_allocated: 'No budget currently', budget_range: 'Not applicable' })).toEqual([])
    expect(ids({ leadership_alignment: 'Fully aligned and championing', change_readiness: 'Resistant to change' })).toContain('leadership_vs_resistance')
    expect(ids({ ai_governance: 'Formal AI governance & oversight', ai_data_privacy: 'No formal data privacy policy' })).toContain('governance_vs_privacy')
    expect(ids({ compliance_requirements: ['None', 'GDPR'] })).toContain('compliance_none_and_more')
    expect(ids({ compliance_requirements: ['None'] })).toEqual([])
  })

  it('lists conflicts before checks and gives text in both languages', () => {
    const r = detectContradictions({
      data_quality: 'High quality, clean, and consistent',
      data_capture_method: ['Written on paper/notebook, then re-entered into a system later'],
      leadership_alignment: 'Fully aligned and championing',
      change_readiness: 'Resistant to change',
    })
    expect(r.map(c => c.kind)).toEqual(['conflict', 'check'])
    expect(contradictionText(r[0], 'en')).toMatch(/leadership/i)
    expect(contradictionText(r[0], 'id')).toMatch(/pimpinan/i)
  })

  it('every option a rule matches on still exists in the question set', () => {
    const checks: [string, string][] = [
      ['data_centralization', 'Fully centralized'], ['data_centralization', 'No centralization'],
      ['data_capture_method', 'photographed and sent via WhatsApp'], ['data_capture_method', 'relies on memory'], ['data_capture_method', 'Written on paper'],
      ['data_infrastructure', 'Spreadsheets / manual files'], ['data_infrastructure', 'Data warehouse or data lake'], ['data_infrastructure', 'Modern data platform'],
      ['data_quality', 'High quality'], ['workflow_standardization', 'Fully standardized'], ['process_documentation', '0-25%'],
      ['process_ownership', 'Clear owners with documented accountability'], ['system_integration', 'Fully integrated'], ['system_integration', 'No integration'],
      ['automation_current', '0-10%'], ['automation_current', '75-100%'], ['manual_hours_per_person', 'Over 20'], ['manual_hours_per_person', '10-20'], ['manual_hours_per_person', 'Not sure'],
      ['estimate_basis', 'Formal time-tracking'], ['fte_count', 'Not sure'], ['fte_count', 'Over 200'], ['fte_count', '51-200'],
      ['company_size', 'Solo'], ['company_size', 'Micro'], ['budget_allocated', 'No budget currently'], ['budget_allocated', 'Yes, with specific allocation'],
      ['budget_range', 'Not applicable'], ['leadership_alignment', 'Fully aligned'], ['change_readiness', 'Resistant'], ['risk_tolerance', 'High'],
      ['ai_governance', 'Formal AI governance'], ['ai_data_privacy', 'No formal data privacy policy'], ['compliance_requirements', 'None'],
      ['internal_capability', 'No technical team'], ['preferred_approach', 'Build in-house'], ['prior_ai_attempts', 'No — this is our first attempt'],
    ]
    for (const [q, needle] of checks) expect(anyOption(q, needle), `${q}: ${needle}`).toBe(true)
  })
})
