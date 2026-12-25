/**
 * Keeps Console threads in step between devices. localStorage is each device's copy;
 * the backend holds the shared one.
 *
 * `updatedAt` on the server is a version. A push says which version its copy is based on
 * (`syncedAt`). If another device saved in between, the server writes nothing and answers
 * with its thread; the two are merged here and pushed again. Deleting wins: a thread
 * deleted on one device is removed from the others and can't be pushed back.
 */
import { authedFetch } from './deployAuth'
import {
  addPendingDelete,
  deleteSession,
  getSession,
  listSessions,
  mergeMessages,
  patchSession,
  pendingDeletes,
  putSession,
  removePendingDelete,
  type Message,
  type PersistedSession,
} from './chatPersistence'

const BACKEND_URL = (process.env.NEXT_PUBLIC_BACKEND_URL || 'https://api.aivory.id').replace(/\/$/, '')
const CONVERSATIONS_URL = `${BACKEND_URL}/api/v1/console/conversations`
/** The server keeps this many messages per thread; a local copy may hold older ones. */
const SERVER_MESSAGE_LIMIT = 100
const MAX_MERGE_ATTEMPTS = 3

export interface SyncHandlers {
  /** A thread's stored messages changed because of another device. */
  onChanged?: (sessionId: string) => void
  /** A thread was removed because another device deleted it. */
  onRemoved?: (sessionId: string) => void
  /** Threads that must not be removed right now (a reply is still arriving). */
  isBusy?: (sessionId: string) => boolean
}

type PushResult =
  | { ok: true; updatedAt?: number }
  | { ok: false; reason: 'deleted' }
  | { ok: false; reason: 'conflict'; conversation: PersistedSession }

const isFinished = (m: Message) => !m.isStreaming

/** Does `local` hold messages the server should have but doesn't? */
function hasUnsentMessages(local: Message[], remote: Message[]): boolean {
  const remoteIds = new Set(remote.map((m) => m.id))
  // On a full server copy, whatever came before its first message was cut on purpose.
  const from = remote.length >= SERVER_MESSAGE_LIMIT ? Math.max(0, local.findIndex((m) => remoteIds.has(m.id))) : 0
  return local.slice(from).some((m) => isFinished(m) && !remoteIds.has(m.id))
}

/** Store the server's thread, merged with this device's copy. True when the local messages changed. */
function applyRemote(remote: PersistedSession): boolean {
  const local = getSession(remote.id)
  if (!local) {
    putSession({ ...remote, syncedAt: remote.updatedAt, dirty: false })
    return true
  }
  const messages = mergeMessages(remote.messages, local.messages, local.dirty ? 'other' : 'base')
  putSession({
    ...local,
    messages,
    updatedAt: Math.max(local.dirty ? local.updatedAt : 0, remote.updatedAt),
    syncedAt: remote.updatedAt,
    dirty: Boolean(local.dirty) || hasUnsentMessages(messages, remote.messages),
  })
  return JSON.stringify(messages) !== JSON.stringify(local.messages)
}

async function put(session: PersistedSession): Promise<PushResult | null> {
  const res = await authedFetch(`${CONVERSATIONS_URL}/${encodeURIComponent(session.id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: session.title || 'New conversation',
      agentType: session.agentType ?? null,
      messages: session.messages.filter(isFinished),
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
      baseUpdatedAt: session.syncedAt ?? 0,
    }),
  })
  return res.ok ? res.json() : null
}

async function pushNow(sessionId: string, handlers: SyncHandlers): Promise<void> {
  for (let attempt = 0; attempt < MAX_MERGE_ATTEMPTS; attempt++) {
    const session = getSession(sessionId)
    if (!session?.dirty || !session.messages.some(isFinished)) return
    const result = await put(session)
    if (!result) return // still marked dirty: the next sync tries again
    if (result.ok) {
      const now = getSession(sessionId)
      const unchanged = now && JSON.stringify(now.messages) === JSON.stringify(session.messages)
      patchSession(sessionId, { syncedAt: result.updatedAt ?? session.updatedAt, dirty: !unchanged })
      return
    }
    if (result.reason === 'deleted') {
      removeLocal(sessionId, handlers)
      return
    }
    if (applyRemote(result.conversation)) handlers.onChanged?.(sessionId)
  }
}

function removeLocal(sessionId: string, handlers: SyncHandlers): void {
  if (handlers.isBusy?.(sessionId) || !getSession(sessionId)) return
  deleteSession(sessionId)
  handlers.onRemoved?.(sessionId)
}

/** One push at a time per thread, so a thread never conflicts with itself. */
const queues = new Map<string, Promise<void>>()

export function pushConversation(sessionId: string, handlers: SyncHandlers = {}): Promise<void> {
  const next = (queues.get(sessionId) ?? Promise.resolve())
    .then(() => pushNow(sessionId, handlers))
    // Non-fatal: localStorage still holds the conversation.
    .catch(() => {})
  queues.set(sessionId, next)
  void next.then(() => { if (queues.get(sessionId) === next) queues.delete(sessionId) })
  return next
}

/** Delete on the server. Remembered until it worked, so a lost request can't bring the thread back. */
export async function pushConversationDelete(sessionId: string): Promise<void> {
  if (!sessionId) return
  try {
    addPendingDelete(sessionId)
    const res = await authedFetch(`${CONVERSATIONS_URL}/${encodeURIComponent(sessionId)}`, { method: 'DELETE' })
    if (res.ok) removePendingDelete(sessionId)
  } catch {
    // Non-fatal: the next sync tries again.
  }
}

/** Bring this device and the server in step. Does nothing when the server can't be reached. */
export async function syncConversations(handlers: SyncHandlers = {}): Promise<void> {
  try {
    await Promise.all(pendingDeletes().map(pushConversationDelete))
    const res = await authedFetch(CONVERSATIONS_URL)
    if (!res.ok) return
    const data = await res.json()
    const remote: PersistedSession[] = Array.isArray(data?.conversations) ? data.conversations : []
    const deletedIds: string[] = Array.isArray(data?.deletedIds) ? data.deletedIds : []

    for (const id of deletedIds) removeLocal(id, handlers)

    // Read again after the wait: the user may have deleted something meanwhile.
    const deletedHere = new Set(pendingDeletes())
    for (const thread of remote) {
      if (deletedHere.has(thread.id) || thread.messages.length === 0) continue
      if (getSession(thread.id)?.syncedAt === thread.updatedAt) continue
      if (applyRemote(thread)) handlers.onChanged?.(thread.id)
    }

    const gone = new Set(deletedIds)
    for (const local of listSessions()) {
      if (gone.has(local.id)) continue
      // Threads from before versions existed, or never sent.
      if (local.syncedAt === undefined && !local.dirty) patchSession(local.id, { dirty: true })
      if (local.dirty || local.syncedAt === undefined) void pushConversation(local.id, handlers)
    }
  } catch {
    // Offline or storage full: this device keeps working on its own copy.
  }
}
