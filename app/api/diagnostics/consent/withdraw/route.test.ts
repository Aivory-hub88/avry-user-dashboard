import { beforeEach, describe, expect, it, vi } from 'vitest'

const calls: { text: string; params: unknown[] }[] = []
let failDelete = false
let failInsert = false

vi.mock('@/lib/db', () => ({
  query: vi.fn(async (text: string, params: unknown[]) => {
    calls.push({ text, params })
    if (text.includes('INSERT') && failInsert) throw new Error('db down')
    if (text.includes('DELETE') && failDelete) throw new Error('db down')
    if (text.includes('DELETE')) return { rows: [{ removed: 7 }] }
    return { rows: [] }
  }),
}))
vi.mock('@/lib/serverAuth', () => ({ getAuthUser: vi.fn() }))

import { getAuthUser } from '@/lib/serverAuth'
import { CONSENT_VERSION } from '@/lib/diagnosticConsent'
import { POST } from './route'

const req = (b?: unknown) => ({ json: async () => { if (b === undefined) throw new Error('no body'); return b } }) as never

describe('POST /api/diagnostics/consent/withdraw', () => {
  beforeEach(() => {
    calls.length = 0
    failDelete = false
    failInsert = false
    vi.mocked(getAuthUser).mockReturnValue({ user_id: 'u1' })
  })

  it('requires a signed-in user and touches nothing without one', async () => {
    vi.mocked(getAuthUser).mockReturnValue(null)
    expect((await POST(req({ deleteData: true }))).status).toBe(401)
    expect(calls).toHaveLength(0)
  })

  it('records a withdrawal for the current wording and keeps the data by default', async () => {
    const res = await POST(req())
    expect(await res.json()).toMatchObject({ ok: true, withdrawn: true, deleted: false })
    expect(calls).toHaveLength(1)
    expect(calls[0].text).toMatch(/INSERT INTO dashboard\.diagnostic_consents/)
    expect(calls[0].text).toMatch(/false/)
    expect(calls[0].params[0]).toBe('u1')
    expect(calls[0].params[1]).toBe(CONSENT_VERSION)
    expect(JSON.parse(calls[0].params[2] as string)).toEqual({ dataDeleted: false })
  })

  it('deletes every diagnostic table for that user only, after recording the withdrawal', async () => {
    const res = await POST(req({ deleteData: true, locale: 'id' }))
    expect(await res.json()).toMatchObject({ ok: true, withdrawn: true, deleted: true, removed: 7 })
    expect(calls).toHaveLength(2)
    expect(calls[0].text).toMatch(/INSERT/)
    expect(JSON.parse(calls[0].params[2] as string)).toEqual({ dataDeleted: true })
    const del = calls[1]
    for (const t of ['diagnostic_contexts', 'diagnostic_results', 'blueprints', 'roadmaps', 'diagnostic_history']) {
      expect(del.text).toContain(`dashboard.${t}`)
    }
    expect(del.params).toEqual(['u1'])
    expect(del.text).not.toContain('diagnostic_consents') // the consent trail itself stays
  })

  it('still withdraws consent when the deletion fails, and says the data is still there', async () => {
    failDelete = true
    const res = await POST(req({ deleteData: true }))
    expect(res.status).toBe(500)
    expect(await res.json()).toMatchObject({ withdrawn: true, deleted: false })
    expect(calls[0].text).toMatch(/INSERT/)
  })

  it('deletes nothing when the withdrawal itself cannot be recorded', async () => {
    failInsert = true
    const res = await POST(req({ deleteData: true }))
    expect(res.status).toBe(500)
    expect(calls.some(c => c.text.includes('DELETE'))).toBe(false)
  })
})
