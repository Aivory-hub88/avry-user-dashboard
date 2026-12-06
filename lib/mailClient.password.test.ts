// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { claimAddress } from './mailClient'

const SECRET = 'Sup3r-secret-pass'

function reply(status: number, body: unknown) {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))
}

let fetchMock: ReturnType<typeof vi.fn>

function memoryStorage(): Storage {
  const m = new Map<string, string>()
  return {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => (m.has(k) ? (m.get(k) as string) : null),
    key: (i: number) => Array.from(m.keys())[i] ?? null,
    removeItem: (k: string) => void m.delete(k),
    setItem: (k: string, v: string) => void m.set(k, String(v)),
  } as Storage
}

beforeEach(() => {
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('localStorage', memoryStorage())
  vi.stubGlobal('sessionStorage', memoryStorage())
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('claimAddress with a password', () => {
  it('sends local_part and password in the POST body only', async () => {
    fetchMock.mockReturnValue(reply(200, { address: 'budi@aivorymail.com' }))
    await claimAddress('budi', SECRET)
    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toMatch(/\/api\/v1\/mail\/claim$/)
    expect(String(url)).not.toContain(SECRET)
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body)).toEqual({ local_part: 'budi', password: SECRET })
    expect(JSON.stringify(init.headers)).not.toContain(SECRET)
  })

  it('returns the address and the one-time IMAP password when the server sends them', async () => {
    fetchMock.mockReturnValue(reply(200, { address: 'budi@aivorymail.com', imap_password: 'imap-once' }))
    expect(await claimAddress('budi', SECRET)).toEqual({ ok: true, address: 'budi@aivorymail.com', imapPassword: 'imap-once' })
  })

  it('treats a missing or empty imap_password as none', async () => {
    fetchMock.mockReturnValue(reply(200, { imap_password: '' }))
    expect(await claimAddress('budi', SECRET)).toEqual({ ok: true, address: null, imapPassword: null })
  })

  it('never writes the password or the IMAP password to storage, console or the URL', async () => {
    const local = vi.spyOn(localStorage, 'setItem')
    const logs = [vi.spyOn(console, 'log'), vi.spyOn(console, 'info'), vi.spyOn(console, 'warn'), vi.spyOn(console, 'error'), vi.spyOn(console, 'debug')]
    fetchMock.mockReturnValueOnce(reply(200, { address: 'a@aivorymail.com', imap_password: 'imap-once' }))
    await claimAddress('budi', SECRET)
    fetchMock.mockReturnValueOnce(reply(409, { detail: { code: 'taken' } }))
    await claimAddress('budi', SECRET)

    for (const call of local.mock.calls) expect(call.join(' ')).not.toMatch(new RegExp(`${SECRET}|imap-once`))
    for (const spy of logs) for (const call of spy.mock.calls) expect(JSON.stringify(call)).not.toMatch(new RegExp(`${SECRET}|imap-once`))
    for (const [url] of fetchMock.mock.calls) expect(String(url)).not.toContain(SECRET)
    expect(window.location.href).not.toContain(SECRET)
    expect(local.mock.calls.length + localStorage.length + sessionStorage.length).toBe(0)
  })

  it('does not echo the password in an error message', async () => {
    fetchMock.mockReturnValue(reply(400, { detail: { code: 'weak_password' } }))
    const r = await claimAddress('budi', SECRET)
    expect(r.ok).toBe(false)
    expect(JSON.stringify(r)).not.toContain(SECRET)
  })
})
