/**
 * Push notifications in the iOS app.
 *
 * The shell (AVRY-iOS-app, src-tauri/src/push.rs) exposes one native command, `push_enable`: it shows
 * iOS's permission prompt and registers with APNs. The answer comes back as an `aivory-push` event
 * on `window`: { status: 'granted' } then { status: 'token', token, environment }, or
 * { status: 'denied' } / { status: 'error', message }. This module turns that into the backend's
 * device registry (avry-backend PUT /api/v1/push/devices, POST /api/v1/push/devices/revoke).
 *
 * The device token is kept in localStorage: it is what lets "off" revoke this device, and its
 * presence means "this user switched notifications on here", so the app re-registers on launch
 * (APNs tokens can change).
 */

import { authedFetch } from './deployAuth'

const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || 'https://backend.aivory.id'

export const PUSH_KINDS = ['approvals', 'runs', 'mentions', 'whatsapp'] as const
export type PushKind = (typeof PUSH_KINDS)[number]

export type PushFailure = 'denied' | 'unsupported' | 'timeout' | 'error'

export class PushError extends Error {
  constructor(public reason: PushFailure, message: string) {
    super(message)
    this.name = 'PushError'
  }
}

const TOKEN_KEY = 'aivory_push_token'
const KINDS_KEY = 'aivory_push_kinds'
// Kinds saved before 'whatsapp' existed (no version) get it once, matching the backend's one-time backfill.
const KINDS_VERSION_KEY = 'aivory_push_kinds_v'
const KINDS_VERSION = '2'
const TOKEN_TIMEOUT_MS = 20_000

type Bridge = { invoke: (cmd: string, args?: unknown) => Promise<unknown> }
type PushEvent =
  | { status: 'granted' }
  | { status: 'token'; token: string; environment: 'sandbox' | 'production' }
  | { status: 'denied' }
  | { status: 'error'; message: string }

function bridge(): Bridge | null {
  if (typeof window === 'undefined') return null
  const w = window as unknown as { __AIVORY_APP__?: unknown; __TAURI_INTERNALS__?: Bridge }
  return w.__AIVORY_APP__ && typeof w.__TAURI_INTERNALS__?.invoke === 'function' ? w.__TAURI_INTERNALS__ : null
}

/** True only inside the iOS app build that has the native push command. */
export function pushSupported(): boolean {
  return bridge() !== null
}

export function storedKinds(): PushKind[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KINDS_KEY) || 'null')
    if (Array.isArray(raw)) {
      const legacy = raw.length > 0 && localStorage.getItem(KINDS_VERSION_KEY) !== KINDS_VERSION
      return PUSH_KINDS.filter((k) => raw.includes(k) || (legacy && k === 'whatsapp'))
    }
  } catch {
    /* fall through */
  }
  return [...PUSH_KINDS]
}

export function pushEnabled(): boolean {
  try {
    return !!localStorage.getItem(TOKEN_KEY)
  } catch {
    return false
  }
}

/** Ask the shell for permission and a token; resolves with the token, or rejects with a PushError. */
function requestToken(): Promise<{ token: string; environment: 'sandbox' | 'production' }> {
  const b = bridge()
  if (!b) return Promise.reject(new PushError('unsupported', 'Notifications are only available in the Aivory app.'))
  return new Promise((resolve, reject) => {
    const done = () => {
      window.removeEventListener('aivory-push', onEvent)
      clearTimeout(timer)
    }
    const onEvent = (e: Event) => {
      const d = (e as CustomEvent<PushEvent>).detail
      if (d.status === 'token') {
        done()
        resolve({ token: d.token, environment: d.environment })
      } else if (d.status === 'denied') {
        done()
        reject(new PushError('denied', 'Notifications are off for Aivory. Turn them on in iOS Settings, then try again.'))
      } else if (d.status === 'error') {
        done()
        reject(new PushError('error', d.message || 'Could not register for notifications.'))
      }
    }
    const timer = setTimeout(() => {
      done()
      reject(new PushError('timeout', 'Notifications did not respond. Check your connection and try again.'))
    }, TOKEN_TIMEOUT_MS)
    window.addEventListener('aivory-push', onEvent)
    b.invoke('push_enable').catch((err) => {
      done()
      reject(new PushError('error', String(err)))
    })
  })
}

async function putDevice(token: string, environment: string, kinds: PushKind[]): Promise<void> {
  const res = await authedFetch(`${BACKEND_URL}/api/v1/push/devices`, {
    method: 'PUT',
    body: JSON.stringify({ token, environment, kinds }),
  })
  if (!res.ok) {
    const detail = await res.json().then((d) => d?.detail).catch(() => null)
    throw new PushError('error', typeof detail === 'string' ? detail : `Could not save notification settings (${res.status}).`)
  }
}

/** Switch notifications on for this device with these kinds. */
export async function enablePush(kinds: PushKind[] = storedKinds()): Promise<void> {
  const { token, environment } = await requestToken()
  await putDevice(token, environment, kinds)
  localStorage.setItem(TOKEN_KEY, token)
  localStorage.setItem(KINDS_KEY, JSON.stringify(kinds))
  localStorage.setItem(KINDS_VERSION_KEY, KINDS_VERSION)
}

/** Change which kinds are sent, keeping the device registered. */
export async function setPushKinds(kinds: PushKind[]): Promise<void> {
  const token = localStorage.getItem(TOKEN_KEY)
  if (!token) throw new PushError('error', 'Notifications are not switched on.')
  // The environment is part of the stored row; re-sending it needs the shell, so ask again (no prompt: already allowed).
  const { token: fresh, environment } = await requestToken()
  await putDevice(fresh, environment, kinds)
  localStorage.setItem(TOKEN_KEY, fresh)
  localStorage.setItem(KINDS_KEY, JSON.stringify(kinds))
  localStorage.setItem(KINDS_VERSION_KEY, KINDS_VERSION)
}

/** Switch notifications off for this device. */
export async function disablePush(): Promise<void> {
  const token = localStorage.getItem(TOKEN_KEY)
  if (token) {
    const res = await authedFetch(`${BACKEND_URL}/api/v1/push/devices/revoke`, {
      method: 'POST',
      body: JSON.stringify({ token }),
    })
    if (!res.ok) throw new PushError('error', `Could not switch notifications off (${res.status}).`)
  }
  localStorage.removeItem(TOKEN_KEY)
}

/**
 * On app launch: if the user switched notifications on here, register again (APNs may hand out a new
 * token). If iOS permission was withdrawn in the meantime, switch off on the server as well. Never throws.
 */
export async function refreshPushRegistration(): Promise<void> {
  if (!pushSupported() || !pushEnabled()) return
  try {
    const { token, environment } = await requestToken()
    await putDevice(token, environment, storedKinds())
    localStorage.setItem(TOKEN_KEY, token)
  } catch (err) {
    if (err instanceof PushError && err.reason === 'denied') {
      await disablePush().catch(() => localStorage.removeItem(TOKEN_KEY))
    }
  }
}
