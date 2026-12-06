import { beforeEach, describe, expect, it, vi } from 'vitest'

type Row = { user_id: string; version: string; granted: boolean; scopes: unknown; created_at: number }
const rows: Row[] = []
let fail = false

vi.mock('@/lib/db', () => ({
  query: vi.fn(async (text: string, params: unknown[]) => {
    if (fail) throw new Error('db down')
    if (text.startsWith('INSERT')) {
      rows.push({ user_id: params[0] as string, version: params[1] as string, granted: true, scopes: JSON.parse(params[2] as string), created_at: rows.length })
      return { rows: [] }
    }
    const mine = rows.filter(r => r.user_id === params[0]).sort((a, b) => b.created_at - a.created_at)
    return { rows: mine.slice(0, 1) }
  }),
}))
vi.mock('@/lib/serverAuth', () => ({ getAuthUser: vi.fn() }))

import { getAuthUser } from '@/lib/serverAuth'
import { CONSENT_VERSION } from '@/lib/diagnosticConsent'
import { GET, POST } from './route'

const req = (b?: unknown) => ({ json: async () => { if (b === undefined) throw new Error('no body'); return b } }) as never

describe('/api/diagnostics/consent', () => {
  beforeEach(() => {
    rows.length = 0
    fail = false
    vi.mocked(getAuthUser).mockReturnValue({ user_id: 'u1' })
  })

  it('requires a signed-in user', async () => {
    vi.mocked(getAuthUser).mockReturnValue(null)
    expect((await GET(req())).status).toBe(401)
    expect((await POST(req({ version: CONSENT_VERSION }))).status).toBe(401)
    expect(rows).toHaveLength(0)
  })

  it('has no consent until one is recorded, then returns the latest', async () => {
    const before = await (await GET(req())).json()
    expect(before.consent).toBeNull()
    expect(before.current_version).toBe(CONSENT_VERSION)

    const res = await POST(req({ version: CONSENT_VERSION, locale: 'id' }))
    expect(res.status).toBe(200)
    const after = await (await GET(req())).json()
    expect(after.consent.version).toBe(CONSENT_VERSION)
    expect(after.consent.granted).toBe(true)
  })

  it('records only against the current wording', async () => {
    const res = await POST(req({ version: '1999-01-01' }))
    expect(res.status).toBe(409)
    expect(rows).toHaveLength(0)
  })

  it('keeps one user\'s consent from counting for another', async () => {
    await POST(req({ version: CONSENT_VERSION }))
    vi.mocked(getAuthUser).mockReturnValue({ user_id: 'u2' })
    expect((await (await GET(req())).json()).consent).toBeNull()
  })

  it('rejects a body that is not JSON and reports storage failure', async () => {
    expect((await POST(req())).status).toBe(400)
    fail = true
    expect((await POST(req({ version: CONSENT_VERSION }))).status).toBe(500)
    expect((await GET(req())).status).toBe(500)
  })
})
