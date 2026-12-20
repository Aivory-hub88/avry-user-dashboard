/**
 * Session Management Utilities
 *
 * Provides functions for managing console session IDs in localStorage.
 * Sessions persist across page refreshes and are only cleared on explicit "New chat" action.
 *
 * The thread pointer is namespaced per user id like chat history itself
 * (see lib/userScopedStorage): one account's open thread never leaks into
 * another login on a shared device, and logout no longer needs to delete
 * anything here.
 *
 * Requirements: 8.1, 8.4
 */
import { claimLegacyKey, scopedKey } from './userScopedStorage'

const SESSION_STORAGE_KEY_BASE = 'console_session_id';

/**
 * Generates a unique session ID using crypto.randomUUID() with fallback to UUID v4
 * 
 * Fallback is needed for HTTP environments where crypto.randomUUID is not available
 * (only available in Secure Context: HTTPS or localhost)
 * 
 * @returns A unique session identifier
 */
export function generateSessionId(): string {
  // Try to use crypto.randomUUID if available (HTTPS/localhost)
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }

  // Fallback: Manual UUID v4 generation using Math.random()
  // Pattern: xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.random() * 16 | 0;
    const v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}

/**
 * Retrieves the current session ID from localStorage, or generates a new one if none exists
 * 
 * @returns The current or newly generated session ID
 */
export function getSessionId(): string {
  if (typeof window === 'undefined') {
    // Server-side rendering: generate temporary ID
    return generateSessionId();
  }

  try {
    const existingSessionId = localStorage.getItem(claimLegacyKey(SESSION_STORAGE_KEY_BASE));
    
    if (existingSessionId) {
      return existingSessionId;
    }
    
    // No existing session, generate new one
    const newSessionId = generateSessionId();
    saveSession(newSessionId);
    return newSessionId;
  } catch (error) {
    // localStorage might be unavailable (private browsing, etc.)
    console.warn('Failed to access localStorage for session management:', error);
    return generateSessionId();
  }
}

/**
 * Saves a session ID to localStorage
 * 
 * @param sessionId - The session ID to persist
 */
export function saveSession(sessionId: string): void {
  if (typeof window === 'undefined') {
    return;
  }

  try {
    localStorage.setItem(claimLegacyKey(SESSION_STORAGE_KEY_BASE), sessionId);
  } catch (error) {
    console.warn('Failed to save session to localStorage:', error);
  }
}

/**
 * Clears the current session from localStorage
 * This should be called when the user clicks "New chat"
 */
export function clearSession(): void {
  if (typeof window === 'undefined') {
    return;
  }

  try {
    localStorage.removeItem(claimLegacyKey(SESSION_STORAGE_KEY_BASE));
  } catch (error) {
    console.warn('Failed to clear session from localStorage:', error);
  }
}

const ROOM_SESSION_KEY_BASE = 'console_room_session_id'

/**
 * The thread the Room lives in. Room is its own conversation (a group chat with the
 * deployed agents), separate from the Direct thread — the pointer is namespaced per
 * user like the Direct one. null until the Room has been opened once.
 */
export function getRoomSessionId(): string | null {
  if (typeof window === 'undefined') return null
  try {
    return localStorage.getItem(claimLegacyKey(ROOM_SESSION_KEY_BASE))
  } catch {
    return null
  }
}

export function saveRoomSessionId(sessionId: string): void {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(claimLegacyKey(ROOM_SESSION_KEY_BASE), sessionId)
  } catch (error) {
    console.warn('Failed to save room session to localStorage:', error)
  }
}

const LAST_AGENT_KEY_BASE = 'console_last_agent'

/** The agent last selected in Console (null = Aivory Console). Per user, like the thread pointer. */
export function getLastAgent(): string | null {
  if (typeof window === 'undefined') return null
  try {
    return localStorage.getItem(scopedKey(LAST_AGENT_KEY_BASE)) || null
  } catch {
    return null
  }
}

export function saveLastAgent(agent: string | null): void {
  if (typeof window === 'undefined') return
  try {
    const key = scopedKey(LAST_AGENT_KEY_BASE)
    if (agent) localStorage.setItem(key, agent)
    else localStorage.removeItem(key)
  } catch {
    // Storage unavailable: the agent is simply not remembered.
  }
}
