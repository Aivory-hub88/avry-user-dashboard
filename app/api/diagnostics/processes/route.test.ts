import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ consent: null as null | { version: string; granted: boolean }, gateOk: true }))
vi.mock('@/lib/db', () => ({ query: vi.fn(async () => ({ rows: h.consent ? [h.consent] : [] })) }))
vi.mock('@/lib/serverAuth', () => ({ getAuthUser: () => ({ user_id: 'u1' }) }))
vi.mock('@/lib/bridgeCaller', () => ({ bridgeCallerHeadersFor: () => ({ 'X-Aivory-User': 'u1' }) }))
vi.mock('@/lib/featureUses', () => ({
  requireRunLeft: async () => (h.gateOk ? { ok: true } : { ok: false, response: Response.json({ code: 'NO_RUNS_LEFT' }, { status: 402 }) }),
}))

const bridge = vi.fn()
const req = (b: unknown) => ({ json: async () => b }) as never
const answers = { pain_points: 'Klien lupa bayar', manual_processes: '', pain_point_hours: '' }

// The mode and the consent version are read when the modules load, as in a build.
async function load(mode?: string) {
  vi.resetModules()
  if (mode) vi.stubEnv('NEXT_PUBLIC_DIAGNOSTIC_PROCESS_ENGINE', mode)
  const { POST } = await import('./route')
  const { CONSENT_VERSION, CONSENT_COPY } = await import('@/lib/diagnosticConsent')
  return { POST, CONSENT_VERSION, CONSENT_COPY }
}

beforeEach(() => {
  h.consent = null
  h.gateOk = true
  bridge.mockReset().mockResolvedValue(Response.json({ matches: [] }))
  vi.stubGlobal('fetch', bridge)
})
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

describe('POST /api/diagnostics/processes', () => {
  it('does not exist while the engine is off, and the wording is the old one', async () => {
    const { POST, CONSENT_VERSION, CONSENT_COPY } = await load()
    expect((await POST(req(answers))).status).toBe(404)
    expect(bridge).not.toHaveBeenCalled()
    expect(CONSENT_VERSION).toBe('2026-12-06.4')
    expect(JSON.stringify(CONSENT_COPY)).not.toMatch(/recognis|mengenali/)
  })
  it('sends nothing for someone who agreed to the older wording only', async () => {
    const { POST, CONSENT_VERSION, CONSENT_COPY } = await load('shadow')
    expect(CONSENT_VERSION).not.toBe('2026-12-06.4')
    expect(CONSENT_COPY.id.highlights[1].body).toContain('mengenali proses')
    expect(CONSENT_COPY.en.items[1].body).toContain('recognising which business processes')
    for (const c of [null, { version: '2026-12-06.4', granted: true }, { version: CONSENT_VERSION, granted: false }]) {
      h.consent = c
      expect((await POST(req(answers))).status).toBe(403)
    }
    expect(bridge).not.toHaveBeenCalled()
  })
  it('passes on the three answers, shortened, and returns the matches', async () => {
    const { POST, CONSENT_VERSION } = await load('v1')
    h.consent = { version: CONSENT_VERSION, granted: true }
    bridge.mockResolvedValue(Response.json({ matches: [{ processId: 'fin_invoicing' }] }))
    const res = await POST(req({ ...answers, pain_points: 'x'.repeat(9000), companyName: 'PT Rahasia' }))
    expect(await res.json()).toEqual({ matches: [{ processId: 'fin_invoicing' }] })
    const [url, init] = bridge.mock.lastCall!
    expect(url).toMatch(/\/diagnostics\/processes$/)
    expect(JSON.parse(init.body)).toEqual({ ...answers, pain_points: 'x'.repeat(4000) })
  })
  it('needs a run left, and turns bridge trouble into an error the page can fall back from', async () => {
    const { POST, CONSENT_VERSION } = await load('v1')
    h.consent = { version: CONSENT_VERSION, granted: true }
    h.gateOk = false
    expect((await POST(req(answers))).status).toBe(402)
    h.gateOk = true
    bridge.mockResolvedValue(new Response('x', { status: 429 }))
    expect((await POST(req(answers))).status).toBe(429)
    bridge.mockRejectedValue(new Error('down'))
    expect((await POST(req(answers))).status).toBe(502)
  })
})
