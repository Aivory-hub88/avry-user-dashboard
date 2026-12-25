// @vitest-environment jsdom
/** Two devices, one account: each has its own localStorage, the server is shared. */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { authedFetch } = vi.hoisted(() => ({ authedFetch: vi.fn() }))
vi.mock('./deployAuth', () => ({ authedFetch }))

import { pushConversation, pushConversationDelete, syncConversations } from './consoleSync'
import { deleteSession, getSession, listSessions, mergeMessages, patchSession, pendingDeletes, saveSessionMessages, type Message } from './chatPersistence'

type Row = { id: string; messages: Message[]; updatedAt: number; deleted?: boolean; [k: string]: unknown }
let rows: Map<string, Row>
let online: boolean

/** Same rules as the backend's console_conversations.py. */
async function server(url: string, init: RequestInit = {}): Promise<Response> {
  if (!online) throw new Error('offline')
  const json = (body: unknown) => new Response(JSON.stringify(body))
  const id = decodeURIComponent(url.split('/conversations/')[1] ?? '')
  const row = rows.get(id)
  if (init.method === 'DELETE') {
    rows.set(id, { id, messages: [], updatedAt: 0, deleted: true })
    return json({ ok: true })
  }
  if (init.method === 'PUT') {
    const { baseUpdatedAt, ...body } = JSON.parse(String(init.body))
    if (row?.deleted) return json({ ok: false, reason: 'deleted' })
    if (row && row.updatedAt !== baseUpdatedAt) return json({ ok: false, reason: 'conflict', conversation: row })
    const updatedAt = Math.max((row?.updatedAt ?? -1) + 1, body.updatedAt)
    rows.set(id, { ...body, id, updatedAt, messages: body.messages.slice(-100) })
    return json({ ok: true, updatedAt })
  }
  const all = [...rows.values()]
  return json({ conversations: all.filter((r) => !r.deleted), deletedIds: all.filter((r) => r.deleted).map((r) => r.id) })
}

const stores: Record<string, Map<string, string>> = {}
function on(device: 'laptop' | 'phone') {
  const store = (stores[device] ??= new Map())
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  })
}

const T = 'thread-1'
const msg = (id: string, extra: object = {}): Message => ({ id, role: 'user', content: `text ${id}`, ...extra })
const texts = () => getSession(T)?.messages.map((m) => m.id)

async function say(...added: Message[]) {
  saveSessionMessages(T, [...(getSession(T)?.messages ?? []), ...added])
  patchSession(T, { dirty: true })
  await pushConversation(T)
}
async function sync(handlers = {}) {
  await syncConversations(handlers)
  await Promise.all(listSessions().map((s) => pushConversation(s.id, handlers)))
}

beforeEach(() => {
  rows = new Map()
  online = true
  for (const k of Object.keys(stores)) delete stores[k]
  authedFetch.mockReset().mockImplementation(server)
})

describe('console sync between two devices', () => {
  it('a thread deleted on the laptop disappears from the phone and stays away', async () => {
    on('laptop'); await say(msg('1'))
    on('phone'); await sync(); expect(texts()).toEqual(['1'])
    on('laptop'); deleteSession(T); await pushConversationDelete(T)
    on('phone')
    const onRemoved = vi.fn()
    await sync({ onRemoved })
    expect(onRemoved).toHaveBeenCalledWith(T)
    expect(getSession(T)).toBeUndefined()
    on('laptop'); await sync(); expect(getSession(T)).toBeUndefined()
  })

  it('a phone that never synced can not bring a deleted thread back', async () => {
    on('laptop'); await say(msg('1'))
    on('phone'); await sync()
    on('laptop'); deleteSession(T); await pushConversationDelete(T)
    on('phone'); await say(msg('2'))
    expect(getSession(T)).toBeUndefined()
    expect(rows.get(T)).toMatchObject({ deleted: true, messages: [] })
  })

  it('a thread is not removed while a reply is arriving', async () => {
    on('phone'); await say(msg('1'))
    rows.set(T, { id: T, messages: [], updatedAt: 0, deleted: true })
    await syncConversations({ isBusy: (id: string) => id === T })
    expect(texts()).toEqual(['1'])
  })

  it('deleting while offline is finished on the next sync', async () => {
    on('laptop'); await say(msg('1'))
    online = false
    deleteSession(T); await pushConversationDelete(T)
    expect(pendingDeletes()).toEqual([T])
    online = true
    await sync()
    expect(getSession(T)).toBeUndefined()
    expect(rows.get(T)?.deleted).toBe(true)
    expect(pendingDeletes()).toEqual([])
  })

  it('messages written on both devices at once are all kept, on both', async () => {
    on('laptop'); await say(msg('1'))
    on('phone'); await sync()
    on('laptop'); await say(msg('2-laptop'))
    on('phone')
    const onChanged = vi.fn()
    saveSessionMessages(T, [...getSession(T)!.messages, msg('3-phone')])
    patchSession(T, { dirty: true })
    await pushConversation(T, { onChanged })
    expect(onChanged).toHaveBeenCalledWith(T)
    const all = ['1', '2-laptop', '3-phone']
    expect(texts()).toEqual(all)
    expect(rows.get(T)?.messages.map((m) => m.id)).toEqual(all)
    on('laptop'); await sync(); expect(texts()).toEqual(all)
  })

  it('a stale device takes the newer thread instead of overwriting it', async () => {
    on('laptop'); await say(msg('1'))
    on('phone'); await sync(); saveSessionMessages(T, getSession(T)!.messages) // opened and left: newer clock, nothing new
    on('laptop'); await say(msg('2'))
    on('phone'); await sync()
    expect(texts()).toEqual(['1', '2'])
    expect(rows.get(T)?.messages).toHaveLength(2)
  })

  it('messages written offline are sent later', async () => {
    on('laptop'); await say(msg('1'))
    online = false; await say(msg('2')); expect(rows.get(T)?.messages).toHaveLength(1)
    online = true; await sync()
    expect(rows.get(T)?.messages).toHaveLength(2)
    expect(getSession(T)?.dirty).toBe(false)
  })

  it('threads saved before versions existed are merged once, then left alone', async () => {
    on('laptop'); saveSessionMessages(T, [msg('1'), msg('2')])
    rows.set(T, { id: T, title: 't', messages: [msg('1')], createdAt: 1, updatedAt: 5 })
    await sync()
    expect(rows.get(T)?.messages).toHaveLength(2)
    authedFetch.mockClear()
    await sync()
    expect(authedFetch).toHaveBeenCalledTimes(1) // the list only
  })

  it('two devices with more messages than the server keeps settle down', async () => {
    const many = Array.from({ length: 130 }, (_, i) => msg(String(i)))
    on('laptop'); await say(...many)
    on('phone'); saveSessionMessages(T, many); await sync()
    on('laptop'); await sync(); on('phone'); await sync(); on('laptop'); await sync()
    authedFetch.mockClear()
    on('phone'); await sync(); on('laptop'); await sync()
    expect(authedFetch.mock.calls.filter((c) => c[1]?.method === 'PUT')).toEqual([])
    expect(texts()).toHaveLength(130)
  })

  it('a tab with an older view does not drop messages when it saves', async () => {
    on('laptop'); await say(msg('1'))
    const otherTab = getSession(T)!.messages
    await say(msg('2'))
    saveSessionMessages(T, otherTab)
    expect(texts()).toEqual(['1', '2'])
  })

  it('an unfinished reply is not sent', async () => {
    on('laptop'); await say(msg('1'), msg('2', { role: 'assistant', isStreaming: true }))
    expect(rows.get(T)?.messages.map((m) => m.id)).toEqual(['1'])
  })

  it('nothing is lost when the server fails', async () => {
    on('laptop'); await say(msg('1'))
    authedFetch.mockResolvedValue(new Response('', { status: 500 }))
    await sync()
    expect(texts()).toEqual(['1'])
  })
})

describe('mergeMessages', () => {
  const ids = (m: Message[]) => m.map((x) => x.id).join('')
  it('keeps older messages in place and adds new ones at the end', () => {
    expect(ids(mergeMessages([msg('c'), msg('d')], [msg('a'), msg('b'), msg('c'), msg('x')], 'base'))).toBe('abcdx')
    expect(ids(mergeMessages([msg('a'), msg('c')], [msg('a'), msg('b'), msg('c')], 'base'))).toBe('abc')
    expect(ids(mergeMessages([], [msg('a')], 'base'))).toBe('a')
  })
  it('keeps an approval decision from either device', () => {
    const decided = msg('a', { approvalOutcome: 'approved' })
    expect(mergeMessages([decided], [msg('a')], 'other')).toEqual([decided])
    expect(mergeMessages([msg('a')], [decided], 'base')).toEqual([decided])
  })
})
