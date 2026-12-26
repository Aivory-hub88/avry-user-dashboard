// @vitest-environment jsdom
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, waitFor, cleanup } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import en from '@/messages/en.json'

class LS { [k: string]: any; getItem(k: string) { return Object.prototype.hasOwnProperty.call(this, k) ? this[k] : null } setItem(k: string, v: any) { this[k] = String(v) } removeItem(k: string) { delete this[k] } clear() { for (const k of Object.keys(this)) delete this[k] } key(i: number) { return Object.keys(this)[i] ?? null } get length() { return Object.keys(this).length } }
const lsi = new LS()
Object.defineProperty(globalThis, 'localStorage', { value: lsi, configurable: true }); Object.defineProperty(window, 'localStorage', { value: lsi, configurable: true })
const server: Record<string, any> = {}
const authedFetch = vi.fn()
const push = vi.fn()
vi.mock('@/lib/deployAuth', () => ({ authedFetch: (...a: any[]) => authedFetch(...a) }))
vi.mock('@/lib/auth', async (o) => ({ ...(await o() as any), getToken: () => 'tok', getUser: () => ({ user_id: 'u1' }) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, replace: push }), usePathname: () => '/', useSearchParams: () => new URLSearchParams() }))
vi.mock('@/hooks/useLocale', () => ({ useLocaleContext: () => ({ locale: 'en', setLocale: () => {} }) }))
vi.mock('@/contexts/RouterContext', () => ({ useRouterContext: () => ({ pendingContext: null, clearPendingContext: () => {} }) }))
const J = (b: any, status = 200) => new Response(JSON.stringify(b), { status })
const wrap = (el: any) => render(<NextIntlClientProvider locale="en" messages={en as any} onError={() => {}}>{el}</NextIntlClientProvider>)
const store = () => authedFetch.mockImplementation(async (u: string, i: any = {}) => {
  const e = String(u).split('/').pop()!
  if (i.method === 'POST') { server[e] = JSON.parse(i.body).data; return J({ success: true }) }
  return J(server[e] ?? null)
})
const bp = (over: any = {}) => ({ blueprint_id: 'b', version: '1', status: 'draft', organization: { name: 'Warung Kopi', industry: 'F&B', size: 'sme' },
  diagnostic_summary: { ai_readiness_score: 40, maturity_level: 'Developing', primary_constraints: ['x'] },
  strategic_objective: { primary_goal: 'Goal', kpi_targets: [{ metric: 'Payback', current: '-', target: '5 months', expected_impact: 'y' }] },
  system_architecture: { data_sources: ['POS'], processing_layers: ['a'], decision_engine: 'd', memory_layer: 'm', execution_layer: ['e'] },
  workflow_modules: [{ workflow_id: 'w1', name: 'Stock alert', trigger: 't', steps: [{ type: 'ingestion', action: 'a' }], integrations_required: [] }],
  risk_assessment: { data_risks: [], operational_risks: [], mitigation_strategies: [] },
  deployment_plan: { phase: 'p', estimated_impact: 'i', estimated_roi_months: 5, waves: [{ name: 'Wave A', included_workflows: ['Stock alert'], notes: 'n' }] }, ...over })
const rm = () => ({ id: 'r', title: 'R', createdAt: new Date().toISOString(), phases: [{ id: 'phase-1', name: 'P1', timeframe: 'M1', description: 'REAL DESCRIPTION', milestones: [{ id: 'm-1-1', title: 'New milestone' }], kpis: [{ id: 'kpi-1-1', label: 'K', target: '10' }] }] })

beforeEach(() => { localStorage.clear(); for (const k in server) delete server[k]; authedFetch.mockReset(); push.mockReset(); store(); (Element.prototype as any).scrollIntoView = () => {} })
afterEach(() => { cleanup();  })

describe('report pages show the client\'s own content', () => {
  it('blueprint: an account without one gets the empty state', async () => {
    localStorage.setItem('aivory_blueprint', 'null')
    const Page = (await import('./blueprint/page')).default
    const { container } = wrap(<Page />)
    await waitFor(() => expect(container.querySelector('h1')?.textContent).toBe(en.blueprint.noBlueprint))
  })
  it('blueprint: a short one is not padded with a sample company', async () => {
    server.blueprint = bp()
    const Page = (await import('./blueprint/page')).default
    const { container } = wrap(<Page />)
    await waitFor(() => expect(container.textContent).toContain('Stock alert'))
    for (const sample of ['SAP', 'Salesforce', 'Operational Cost Index', '−30% by Q4', 'Wave 2 — Expansion']) {
      expect(container.textContent).not.toContain(sample)
    }
  })
  it('blueprint: missing parts are left out', async () => {
    server.blueprint = bp({ workflow_modules: [], strategic_objective: { primary_goal: 'Goal' }, deployment_plan: null })
    const Page = (await import('./blueprint/page')).default
    const { container } = wrap(<Page />)
    await waitFor(() => expect(container.textContent).toContain('Goal'))
    expect(container.textContent).not.toContain(en.blueprint.workflowModulesTitle)
    expect(container.textContent).not.toContain(en.blueprint.keyMetricsTargets)
  })
  it('blueprint: an unknown payback is left out, not shown as 6 months', async () => {
    server.blueprint = bp({ deployment_plan: { ...bp().deployment_plan, estimated_roi_months: null } })
    const Page = (await import('./blueprint/page')).default
    const { container } = wrap(<Page />)
    await waitFor(() => expect(container.textContent).toContain('Wave A'))
    expect(container.textContent).not.toContain(en.blueprint.estimatedRoiLabel)
    expect(container.textContent).not.toMatch(/6 months/)
  })
  it('roadmap: shows its own phase description and figures, not field names', async () => {
    const saved = rm()
    saved.phases[0].kpis[0].target = 'calculations.hoursReclaimedPerYear (jam per tahun)'
    server.roadmap = saved
    server.context = { company: 'X', currency: 'USD', calculations: { hoursReclaimedPerYear: 1316 } }
    const Page = (await import('./roadmap/page')).default
    const { container } = wrap(<Page />)
    await waitFor(() => expect(container.textContent).toContain('REAL DESCRIPTION'))
    expect(container.textContent).not.toContain('$3,525')
    expect(container.textContent).not.toContain('calculations.')
    expect(container.textContent).toMatch(/hours per year/)
  })
  it('roadmap: a phase without kpis does not crash the page', async () => {
    const saved: any = rm()
    delete saved.phases[0].kpis
    server.roadmap = saved
    const Page = (await import('./roadmap/page')).default
    const { container } = wrap(<Page />)
    await waitFor(() => expect(container.textContent).toContain('New milestone'))
  })
  it('final result: an account without a report goes to the diagnostic', async () => {
    localStorage.setItem('aivory_diagnostic_context', 'null')
    const Page = (await import('./diagnostics/deep/final-result/page')).default
    wrap(<Page />)
    await waitFor(() => expect(push).toHaveBeenCalledWith('/diagnostics/deep'), { timeout: 3000 })
  })
})
