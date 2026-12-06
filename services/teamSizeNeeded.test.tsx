// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { buildDiagnosticContext } from './deepDiagnostic'
import { SOLO_COMPANY_SIZE } from '@/lib/planForTeam'
import TeamSizeNeeded from '@/components/result/TeamSizeNeeded'

afterEach(cleanup)

const base: any = {
  companyName: 'PT Uji', operating_country: 'Indonesia', currency: 'IDR — Indonesian Rupiah (Rp)',
  industry: 'E-commerce / Retail', company_size: 'Small (11–50 employees)', annual_revenue: '$500k – $1M',
  manual_hours_per_person: '10-20 hours/person/week', budget_range: '$50k - $100k', automation_current: '0-10%',
}

describe('team size needed', () => {
  it('is present, with rising labor value, when per-person hours were given without a team size', () => {
    const c = buildDiagnosticContext({ ...base, fte_count: 'Not sure' })
    expect(c.quantitative.teamSizeSource).toBe('assumed_one')
    const v = c.teamSizeNeeded!.bands.map(b => b.annualSavingsLocal as number)
    expect(v).toHaveLength(3)
    expect(v[0]).toBeGreaterThan(0)
    expect(v[1]).toBeGreaterThan(v[0])
    expect(v[2]).toBeGreaterThan(v[1])
  })
  it('is absent when the team size is known or the company is solo', () => {
    expect(buildDiagnosticContext({ ...base, fte_count: '6-15 FTEs' }).teamSizeNeeded).toBeUndefined()
    const solo = buildDiagnosticContext({ ...base, company_size: SOLO_COMPANY_SIZE, fte_count: 'Not sure' })
    expect(solo.quantitative.teamSizeSource).not.toBe('assumed_one')
    expect(solo.teamSizeNeeded).toBeUndefined()
  })
  it('saves the context once, not once per what-if variant', () => {
    const set = vi.fn()
    vi.stubGlobal('localStorage', { setItem: set, getItem: () => null, removeItem: () => {} })
    buildDiagnosticContext({ ...base, fte_count: 'Not sure' })
    expect(set.mock.calls.filter(c => c[0] === 'aivory_diagnostic_context')).toHaveLength(1)
    vi.unstubAllGlobals()
  })
  it('renders the range and a link, and no return figures', () => {
    const c = buildDiagnosticContext({ ...base, fte_count: 'Not sure' })
    const { container } = render(<TeamSizeNeeded data={c.teamSizeNeeded!} locale="en" format={v => `Rp ${Math.round(v)}`} />)
    expect(container.innerHTML).toContain('1-5 people')
    expect(container.querySelector('a')?.getAttribute('href')).toBe('/diagnostics/deep')
    expect(container.innerHTML).not.toMatch(/%/)
  })
})
