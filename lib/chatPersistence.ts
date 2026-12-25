/**
 * Chat Session Persistence Module
 *
 * Persists chat messages per session to localStorage so they survive
 * page refreshes and session switches.
 *
 * Threads are namespaced per user id (see lib/userScopedStorage) — logout
 * no longer wipes anyone's history, and a different login on a shared
 * device gets its own empty store instead of the previous account's
 * threads. Pre-namespace threads are claimed once, on first access.
 */
import { claimLegacyKey, scopedKey } from './userScopedStorage'

// Local Message type to avoid circular imports with console page
export interface Message {
  id: string
  role: "user" | "assistant"
  content: string
  isStreaming?: boolean
  /** Room-mode attribution — survives reloads so multi-agent threads keep
   *  the right avatar per bubble. Absent = direct thread (global target). */
  agentType?: string | null
  agentName?: string
}

export interface PersistedSession {
  id: string              // UUID session ID
  title: string           // Auto-generated from first user message (max 50 chars)
  messages: Message[]     // Full message history
  createdAt: number       // Unix timestamp
  updatedAt: number       // Unix timestamp of last message
  /** Prebuilt-agent type this thread belongs to; null = Aivory Console (Generalist). */
  agentType: string | null
  /** Server version this copy is based on; absent = never synced (see lib/consoleSync). */
  syncedAt?: number
  /** Holds changes the server doesn't have yet. */
  dirty?: boolean
}

export class ChatStorageError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ChatStorageError"
  }
}

const SESSIONS_KEY_BASE = "aivory_chat_sessions"
const PENDING_DELETES_KEY_BASE = "aivory_chat_pending_deletes"

/**
 * Load all persisted sessions from localStorage.
 * Returns empty array on JSON parse errors or missing data.
 */
function loadAllSessions(): PersistedSession[] {
  try {
    const raw = localStorage.getItem(claimLegacyKey(SESSIONS_KEY_BASE))
    if (!raw) return []
    const parsed = JSON.parse(raw)
    // Migration: sessions persisted before agentType existed get null,
    // meaning Aivory Console (Generalist) — same brain they were on.
    return parsed.map((s: Omit<PersistedSession, 'agentType'> & { agentType?: string | null }) => ({
      ...s,
      agentType: s.agentType ?? null,
    }))
  } catch {
    return []
  }
}

/**
 * Save the sessions array to localStorage.
 * Throws ChatStorageError on QuotaExceededError.
 * Returns false if quota exceeded, true on success.
 */
/**
 * Image attachments carry their full data URL (megabytes) for the one send that
 * needs it. Persisting that would fill the ~5 MB localStorage quota in a couple of
 * screenshots, so history keeps only the attachment's name/type. The card never
 * renders the pixels.
 */
type WithAttachments = { attachments?: Array<{ content?: string; base64?: string }> }

export function stripHeavyAttachments(sessions: PersistedSession[]): PersistedSession[] {
  const heavy = (c?: string) => typeof c === "string" && c.startsWith("data:image/")
  const isHeavy = (m: WithAttachments) => !!m.attachments?.some(a => heavy(a.content) || a.base64)
  return sessions.map(s => {
    if (!s.messages.some(m => isHeavy(m as WithAttachments))) return s
    return {
      ...s,
      messages: s.messages.map(m => {
        const w = m as WithAttachments
        if (!isHeavy(w)) return m
        return { ...m, attachments: w.attachments!.map(a => ({ ...a, content: heavy(a.content) ? undefined : a.content, base64: undefined })) }
      }),
    }
  })
}

function persistSessions(sessions: PersistedSession[]): boolean {
  try {
    localStorage.setItem(claimLegacyKey(SESSIONS_KEY_BASE), JSON.stringify(stripHeavyAttachments(sessions)))
    return true
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === "QuotaExceededError") {
      throw new ChatStorageError("Chat history storage is full")
    }
    throw err
  }
}

const outcomeOf = (m: Message) => (m as { approvalOutcome?: unknown }).approvalOutcome

/**
 * All messages of both lists, in the order of `base`. Messages only `other` has go after
 * what `base` ends with, except older ones, which keep their place.
 */
export function mergeMessages<M extends Message>(base: M[], other: M[], prefer: 'base' | 'other'): M[] {
  const otherById = new Map(other.map((m) => [m.id, m]))
  const baseIds = new Set(base.map((m) => m.id))
  const result = base.map((m) => {
    const o = otherById.get(m.id)
    if (!o) return m
    const [first, second] = prefer === 'other' ? [o, m] : [m, o]
    // A decision made on either device stands.
    return !outcomeOf(first) && outcomeOf(second) ? second : first
  })
  let lastShared = -1
  other.forEach((m, i) => { if (baseIds.has(m.id)) lastShared = i })
  let insertAt = 0
  other.forEach((m, i) => {
    if (baseIds.has(m.id)) insertAt = result.findIndex((r) => r.id === m.id) + 1
    else if (i < lastShared) result.splice(insertAt++, 0, m)
    else result.push(m)
  })
  return result
}

/**
 * Save messages for a given session ID.
 * Auto-generates title from first user message (max 50 chars).
 * Updates `updatedAt` timestamp.
 * Finished messages already stored are never dropped: another device or tab may have
 * added them while the caller's list was on screen.
 * `agentType` stamps which agent this thread belongs to — only applied the
 * first time a session is created; an existing session keeps the agent it
 * started with even if the caller's current agent selection has moved on.
 * Throws ChatStorageError if localStorage quota is exceeded.
 */
export function saveSessionMessages(
  sessionId: string,
  messages: Message[],
  agentType: string | null = null,
): boolean {
  const sessions = loadAllSessions()
  const existing = sessions.find(s => s.id === sessionId)

  const title =
    messages.find(m => m.role === "user")?.content.slice(0, 50) || "New chat"

  if (existing) {
    const given = new Set(messages.map(m => m.id))
    const stored = existing.messages.filter(m => !m.isStreaming)
    existing.messages = stored.some(m => !given.has(m.id)) ? mergeMessages(stored, messages, 'other') : messages
    existing.updatedAt = Date.now()
    if (existing.title === "New chat" && title !== "New chat") {
      existing.title = title
    }
  } else {
    sessions.unshift({
      id: sessionId,
      title,
      messages,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      agentType,
    })
  }

  return persistSessions(sessions)
}

/**
 * Look up a single persisted session, agentType included.
 * Used to restore which agent a thread belongs to when it's reopened.
 */
export function getSession(sessionId: string): PersistedSession | undefined {
  return loadAllSessions().find(s => s.id === sessionId)
}

/**
 * Load messages for a given session ID.
 * Returns empty array if session not found or on parse error.
 */
export function loadSessionMessages(sessionId: string): Message[] {
  const sessions = loadAllSessions()
  return sessions.find(s => s.id === sessionId)?.messages || []
}

/**
 * List all persisted sessions sorted by `updatedAt` descending (most recent first).
 */
export function listSessions(): PersistedSession[] {
  const sessions = loadAllSessions()
  return sessions.sort((a, b) => b.updatedAt - a.updatedAt)
}

/**
 * Delete a single session by ID without affecting others.
 */
export function deleteSession(sessionId: string): void {
  const sessions = loadAllSessions()
  const filtered = sessions.filter(s => s.id !== sessionId)
  persistSessions(filtered)
}

/** Add a session, or replace the stored one with the same ID. */
export function putSession(session: PersistedSession): void {
  const sessions = loadAllSessions()
  const at = sessions.findIndex(s => s.id === session.id)
  if (at >= 0) sessions[at] = session
  else sessions.unshift(session)
  persistSessions(sessions)
}

/** Change some fields of a stored session. No-op if it isn't stored. */
export function patchSession(sessionId: string, fields: Partial<PersistedSession>): void {
  const session = getSession(sessionId)
  if (session) putSession({ ...session, ...fields })
}

/** Threads deleted here that the server has not confirmed yet. */
export function pendingDeletes(): string[] {
  try {
    const ids = JSON.parse(localStorage.getItem(scopedKey(PENDING_DELETES_KEY_BASE)) ?? "[]")
    return Array.isArray(ids) ? ids : []
  } catch {
    return []
  }
}

export function addPendingDelete(sessionId: string): void {
  localStorage.setItem(scopedKey(PENDING_DELETES_KEY_BASE), JSON.stringify([...new Set([...pendingDeletes(), sessionId])]))
}

export function removePendingDelete(sessionId: string): void {
  localStorage.setItem(scopedKey(PENDING_DELETES_KEY_BASE), JSON.stringify(pendingDeletes().filter(id => id !== sessionId)))
}

/**
 * Update the title of an existing session.
 * No-op if session not found.
 */
export function updateSessionTitle(sessionId: string, title: string): void {
  const sessions = loadAllSessions()
  const session = sessions.find(s => s.id === sessionId)
  if (session) {
    session.title = title
    persistSessions(sessions)
  }
}
