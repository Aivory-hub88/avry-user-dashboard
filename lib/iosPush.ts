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

export const PUSH_KINDS = ['approvals', 'runs', 'mentions'] as const
export type PushKind = (typeof PUSH_KINDS)[number]

export type PushFailure = 'denied' | 'unsupported' | 'timeout' | 'error'

export class PushError extends Error {
  constructor(public reason: PushFailure, message: string) {
    super(message)
    this.name = 'PushError'
  }
}

const TOKEN_KEY = 'aivory_push_token'
const LA_SENT_KEY = 'aivory_push_la_sent'
const KINDS_KEY = 'aivory_push_kinds'
const TOKEN_TIMEOUT_MS = 20_000

type Bridge = { invoke: (cmd: string, args?: unknown) => Promise<unknown> }
type PushEvent =
  | { status: 'granted' }
  | { status: 'token'; token: string; environment: 'sandbox' | 'production' }
  | { status: 'denied' }
  | { status: 'error'; message: string }

type Shell = { __AIVORY_APP__?: unknown; __AIVORY_DESKTOP__?: { platform?: string }; __TAURI_INTERNALS__?: Bridge }

/** The iOS shell sets window.__AIVORY_APP__; the Mac shell sets window.__AIVORY_DESKTOP__ (the page must not
 *  treat the Mac app as the phone layout, which is what __AIVORY_APP__ means elsewhere). */
function bridge(): Bridge | null {
  if (typeof window === 'undefined') return null
  const w = window as unknown as Shell
  return (w.__AIVORY_APP__ || w.__AIVORY_DESKTOP__) && typeof w.__TAURI_INTERNALS__?.invoke === 'function' ? w.__TAURI_INTERNALS__ : null
}

export type PushPlatform = 'ios' | 'macos'

/** Which app this is: APNs is addressed to that app's bundle id, so the backend needs to know. */
export function pushPlatform(): PushPlatform {
  if (typeof window === 'undefined') return 'ios'
  return (window as unknown as Shell).__AIVORY_DESKTOP__?.platform === 'macos' ? 'macos' : 'ios'
}

/** True only inside an Aivory app build (iOS or Mac) that has the native push command. */
export function pushSupported(): boolean {
  return bridge() !== null
}

export function storedKinds(): PushKind[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KINDS_KEY) || 'null')
    if (Array.isArray(raw)) return PUSH_KINDS.filter((k) => raw.includes(k))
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
        reject(
          new PushError(
            'denied',
            `Notifications are off for Aivory. Turn them on in ${pushPlatform() === 'macos' ? 'System Settings' : 'iOS Settings'}, then try again.`,
          ),
        )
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
    body: JSON.stringify({ token, environment, platform: pushPlatform(), kinds }),
  })
  if (!res.ok) {
    const detail = await res.json().then((d) => d?.detail).catch(() => null)
    throw new PushError('error', typeof detail === 'string' ? detail : `Could not save notification settings (${res.status}).`)
  }
}

/**
 * The Live Activity push-to-start token (iOS 17.2+): lets the backend put Approve / Deny buttons on the
 * Lock Screen. It belongs to this device's registration, so it is sent after the device token is saved.
 * The shell exposes it as window.__AIVORY_APP__.liveActivityToken (and the `live_activity_token` command,
 * for a page that loaded after iOS issued it). Never throws: the normal notification does not depend on it.
 */
export function pushLiveActivityToken(): Promise<string | null> {
  const b = bridge()
  const w = window as unknown as { __AIVORY_APP__?: { liveActivityToken?: unknown } }
  const cached = w.__AIVORY_APP__?.liveActivityToken
  if (typeof cached === 'string' && cached) return Promise.resolve(cached)
  if (!b) return Promise.resolve(null)
  return b.invoke('live_activity_token').then((t) => (typeof t === 'string' && t ? t : null)).catch(() => null)
}

export async function syncLiveActivityToken(): Promise<void> {
  try {
    const device = localStorage.getItem(TOKEN_KEY)
    const la = await pushLiveActivityToken()
    if (!device || !la || localStorage.getItem(LA_SENT_KEY) === `${device}:${la}`) return
    const res = await authedFetch(`${BACKEND_URL}/api/v1/push/devices/live-activity`, {
      method: 'PUT',
      body: JSON.stringify({ token: device, live_activity_token: la }),
    })
    if (res.ok) localStorage.setItem(LA_SENT_KEY, `${device}:${la}`)
  } catch {
    // Retried on the next launch.
  }
}

/** Switch notifications on for this device with these kinds. */
export async function enablePush(kinds: PushKind[] = storedKinds()): Promise<void> {
  const { token, environment } = await requestToken()
  await putDevice(token, environment, kinds)
  localStorage.setItem(TOKEN_KEY, token)
  localStorage.setItem(KINDS_KEY, JSON.stringify(kinds))
  void syncLiveActivityToken()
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
let liveActivityListening = false

export async function refreshPushRegistration(): Promise<void> {
  if (!pushSupported() || !pushEnabled()) return
  if (!liveActivityListening) {
    // iOS may issue (or rotate) the push-to-start token after the page is up.
    liveActivityListening = true
    window.addEventListener('aivory-live-activity', () => void syncLiveActivityToken())
  }
  try {
    const { token, environment } = await requestToken()
    await putDevice(token, environment, storedKinds())
    localStorage.setItem(TOKEN_KEY, token)
    void syncLiveActivityToken()
  } catch (err) {
    if (err instanceof PushError && err.reason === 'denied') {
      await disablePush().catch(() => localStorage.removeItem(TOKEN_KEY))
    }
  }
}

/**
 * A tapped notification carries `url` (the backend sends "/inbox" for approvals). The shell reports it
 * as an `aivory-push-open` event on `window` ({ url }); only a path inside this app is followed.
 */
export function pushOpenPath(detail: unknown): string | null {
  const url = (detail as { url?: unknown } | null)?.url
  return typeof url === 'string' && /^\/(?![/\\])/.test(url) ? url : null
}
