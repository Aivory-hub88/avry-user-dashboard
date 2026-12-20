import { scopedKey } from "./userScopedStorage"

/**
 * Last-known data for a screen, so it can be drawn at once and reconciled when the fetch lands
 * (docs/IOS-UI-RULES.md rule 8). Memory first (tab switches), then local storage scoped to the
 * signed-in user (a restart). Only for client-only screens: reading storage in an initial state
 * of something the server also renders would not match on hydration.
 */
const MAX_BYTES = 200_000
const memory = new Map<string, unknown>()
const PREFIX = "aivory_swr_"

export function readCached<T>(key: string): T | null {
  if (memory.has(key)) return memory.get(key) as T
  if (typeof window === "undefined") return null
  try {
    const raw = localStorage.getItem(scopedKey(PREFIX + key))
    if (!raw) return null
    const data = JSON.parse(raw) as T
    memory.set(key, data)
    return data
  } catch {
    return null
  }
}

export function writeCached<T>(key: string, data: T): void {
  memory.set(key, data)
  if (typeof window === "undefined") return
  try {
    const raw = JSON.stringify(data)
    if (raw.length <= MAX_BYTES) localStorage.setItem(scopedKey(PREFIX + key), raw)
  } catch {
    // Storage full or unavailable: the memory copy still serves this session.
  }
}

/** Drops every saved copy (sign-out on a shared device). */
export function clearCached(): void {
  memory.clear()
  if (typeof window === "undefined") return
  try {
    const doomed: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k && k.startsWith(PREFIX)) doomed.push(k)
    }
    doomed.forEach((k) => localStorage.removeItem(k))
  } catch {
    // nothing to clear
  }
}
