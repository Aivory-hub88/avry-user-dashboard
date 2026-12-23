import { authedFetch } from './deployAuth'
import type { PersistedSession } from './chatPersistence'

const BACKEND_URL = (process.env.NEXT_PUBLIC_BACKEND_URL || 'https://api.aivory.id').replace(/\/$/, '')

export async function fetchRemoteConversations(): Promise<PersistedSession[]> {
  try {
    const res = await authedFetch(`${BACKEND_URL}/api/v1/console/conversations`)
    if (!res.ok) return []
    const data = await res.json()
    return Array.isArray(data?.conversations) ? data.conversations : []
  } catch {
    return []
  }
}

export async function pushConversationUpsert(session: PersistedSession): Promise<void> {
  if (!session.id || session.messages.length === 0) return
  try {
    await authedFetch(`${BACKEND_URL}/api/v1/console/conversations/${encodeURIComponent(session.id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: session.title || 'New conversation',
        agentType: session.agentType ?? null,
        messages: session.messages,
        createdAt: session.createdAt,
        updatedAt: session.updatedAt,
      }),
    })
  } catch {
    // Non-fatal: localStorage still holds the conversation.
  }
}

export async function pushConversationDelete(sessionId: string): Promise<void> {
  if (!sessionId) return
  try {
    await authedFetch(`${BACKEND_URL}/api/v1/console/conversations/${encodeURIComponent(sessionId)}`, {
      method: 'DELETE',
    })
  } catch {
    // Non-fatal.
  }
}
