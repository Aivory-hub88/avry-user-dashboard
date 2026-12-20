import { describe, expect, it, vi } from 'vitest'
import { draftNote, inboundNotes } from './whatsappPush'
import { notifyWhatsApp } from './pushNotifyServer'
import type { LoggedEntry } from './whatsappInbound'

const ID = '11111111-2222-3333-4444-555555555555'
const entry = (over: Partial<LoggedEntry> = {}, text = 'secret price list please'): LoggedEntry => ({
  contactId: ID,
  contactName: 'Samuel',
  message: { id: 'm1', from: '628123456789', text } as LoggedEntry['message'],
  ...over,
})

describe('inboundNotes', () => {
  it('sends one push per contact, however many messages arrived', () => {
    const notes = inboundNotes([entry(), entry(), entry({ contactId: '99999999-2222-3333-4444-555555555555', contactName: 'Dewi' })])
    expect(notes.map((n) => n.title)).toEqual(['Samuel', 'Dewi'])
  })
  it('never puts the message text in the push', () => {
    const [n] = inboundNotes([entry()])
    expect(JSON.stringify(n)).not.toContain('secret')
    expect(n).toEqual({ title: 'Samuel', body: 'New WhatsApp message', url: `/crm/contact/${ID}` })
  })
  it('falls back to the number when the contact has no name, and drops a link it cannot trust', () => {
    const [n] = inboundNotes([entry({ contactName: '  ', contactId: 'not-a-uuid' })])
    expect(n.title).toBe('+628123456789')
    expect(n.url).toBeUndefined()
  })
})

describe('draftNote', () => {
  it('asks for a person only when the draft needs one', () => {
    expect(draftNote(entry(), 'drafted')?.body).toMatch(/ready to review/)
    expect(draftNote(entry(), 'held')?.body).toMatch(/held back/)
    for (const o of ['sent', 'skipped', 'off', 'empty'] as const) expect(draftNote(entry(), o)).toBeNull()
  })
})

describe('notifyWhatsApp', () => {
  it('posts to the backend with the shared secret and in-app link', async () => {
    vi.stubEnv('DASHBOARD_AGENT_TURN_TOKEN', 'tok')
    const f = vi.fn(async () => ({ ok: true })) as unknown as typeof fetch
    expect(await notifyWhatsApp('u1', { title: 'Samuel', body: 'New WhatsApp message', url: '/crm/contact/x' }, f)).toBe(true)
    const [url, init] = (f as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit]
    expect(url).toMatch(/\/api\/v1\/push\/internal\/whatsapp$/)
    expect((init.headers as Record<string, string>)['x-agent-turn-token']).toBe('tok')
    expect(JSON.parse(init.body as string)).toEqual({ user_id: 'u1', title: 'Samuel', body: 'New WhatsApp message', url: '/crm/contact/x' })
    vi.unstubAllEnvs()
  })
  it('does nothing without the secret, and never throws when the backend is down', async () => {
    vi.stubEnv('DASHBOARD_AGENT_TURN_TOKEN', '')
    const f = vi.fn() as unknown as typeof fetch
    expect(await notifyWhatsApp('u1', { title: 't', body: 'b' }, f)).toBe(false)
    expect(f).not.toHaveBeenCalled()
    vi.stubEnv('DASHBOARD_AGENT_TURN_TOKEN', 'tok')
    const down = vi.fn(async () => { throw new Error('ECONNREFUSED') }) as unknown as typeof fetch
    expect(await notifyWhatsApp('u1', { title: 't', body: 'b' }, down)).toBe(false)
    vi.unstubAllEnvs()
  })
})
