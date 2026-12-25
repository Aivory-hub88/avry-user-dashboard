// @vitest-environment jsdom
/** What another device's changes do to the thread that is open on this one. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'

const { authedFetch, sendAgentMessage } = vi.hoisted(() => ({ authedFetch: vi.fn(), sendAgentMessage: vi.fn() }))
vi.mock('@/lib/deployAuth', async () => ({ ...(await vi.importActual<object>('@/lib/deployAuth')), authedFetch }))
vi.mock('@/lib/agentChat', async () => ({ ...(await vi.importActual<object>('@/lib/agentChat')), sendAgentMessage }))
vi.mock('@/lib/agentApprovals', () => ({ notifyApprovalsChanged: vi.fn() }))
vi.mock('@/contexts/ModeContext', () => ({ useMode: () => ({ agentTarget: 'leads_qualifier', setAgentTarget: vi.fn() }) }))

import { useChat } from './useChat'

let remote: { conversations: unknown[]; deletedIds: string[] }
const json = (body: unknown) => new Response(JSON.stringify(body))
const user = (id: string) => ({ id, role: 'user', content: `text ${id}` })
const thread = (id: string, updatedAt: number, ...ids: string[]) =>
  ({ id, title: 't', agentType: 'leads_qualifier', createdAt: 1, updatedAt, messages: ids.map(user) })

const setup = () => renderHook(() => useChat({
  attachments: [], clearAttachments: vi.fn(), processEvent: vi.fn(), resetAgentic: vi.fn(),
  triggerClassification: vi.fn(), addToast: vi.fn(),
}))

let clock = 1_800_000_000_000
/** Coming back to the tab. */
async function focus() {
  clock += 10_000
  await act(async () => { window.dispatchEvent(new Event('focus')); await new Promise((r) => setTimeout(r, 20)) })
}

afterEach(cleanup)
beforeEach(() => {
  const store = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  })
  vi.spyOn(Date, 'now').mockImplementation(() => clock++)
  remote = { conversations: [], deletedIds: [] }
  sendAgentMessage.mockReset()
  authedFetch.mockReset().mockImplementation(async (_url: string, init?: RequestInit) =>
    init?.method === 'PUT' ? json({ ok: true, updatedAt: JSON.parse(String(init.body)).updatedAt }) : json(remote))
})

describe('useChat and other devices', () => {
  it('shows new messages in the open thread, and closes it when it was deleted elsewhere', async () => {
    const { result } = setup()
    const id = result.current.currentSessionId
    remote.conversations = [thread(id, 10, 'a', 'b')]
    await focus()
    expect(result.current.messages.map((m) => m.id)).toEqual(['a', 'b'])

    remote = { conversations: [], deletedIds: [id] }
    await focus()
    expect(result.current.messages).toEqual([])
    expect(result.current.currentSessionId).not.toBe(id)
    expect(result.current.sessions).toEqual([])
  })

  it('keeps the reply that is arriving and the messages from the other device', async () => {
    let answer: (v: unknown) => void = () => {}
    sendAgentMessage.mockReturnValue(new Promise((r) => { answer = r }))
    const { result } = setup()
    const id = result.current.currentSessionId
    let sending: Promise<void> | void
    act(() => { sending = result.current.handleSend('hello', []) })
    await waitFor(() => expect(sendAgentMessage).toHaveBeenCalled())

    remote.conversations = [thread(id, 10, 'phone')]
    await focus()
    expect(result.current.messages.map((m) => m.content)).toEqual(['text phone', 'hello', ''])

    await act(async () => { answer({ reply: 'hi there', pendingApproval: null }); await sending })
    expect(result.current.messages.map((m) => m.content)).toEqual(['text phone', 'hello', 'hi there'])
    await waitFor(() => {
      const puts = authedFetch.mock.calls.filter((c) => c[1]?.method === 'PUT').map((c) => JSON.parse(c[1].body))
      expect(puts.at(-1)?.baseUpdatedAt).toBe(10)
      expect(puts.at(-1)?.messages.map((m: { content: string }) => m.content)).toEqual(['text phone', 'hello', 'hi there'])
    })
  })
})
