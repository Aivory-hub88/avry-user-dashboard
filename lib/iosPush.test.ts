// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const authedFetch = vi.fn()
vi.mock('./deployAuth', () => ({ authedFetch: (...a: unknown[]) => authedFetch(...a) }))

import { PushError, disablePush, enablePush, pushEnabled, pushSupported, refreshPushRegistration, setPushKinds, storedKinds, syncLiveActivityToken } from './iosPush'

type W = Window & { __AIVORY_APP__?: unknown; __AIVORY_DESKTOP__?: unknown; __TAURI_INTERNALS__?: { invoke: (c: string) => Promise<unknown> } }
const w = window as W

/** A shell that answers push_enable with these events, in order. */
function shell(...events: object[]) {
  w.__AIVORY_APP__ = { platform: 'ios' }
  const invoke = vi.fn(async () => {
    for (const detail of events) window.dispatchEvent(new CustomEvent('aivory-push', { detail }))
  })
  w.__TAURI_INTERNALS__ = { invoke }
  return invoke
}
const ok = () => Promise.resolve({ ok: true, status: 200, json: async () => ({}) })

// The test runtime's own localStorage is incomplete; a Map-backed one behaves like the real thing.
function installStorage() {
  const m = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
    setItem: (k: string, v: string) => void m.set(k, String(v)),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
  })
}

beforeEach(() => {
  installStorage()
  authedFetch.mockReset()
  authedFetch.mockImplementation(ok)
})
afterEach(() => {
  vi.unstubAllGlobals()
  delete w.__AIVORY_APP__
  delete w.__AIVORY_DESKTOP__
  delete w.__TAURI_INTERNALS__
})

describe('iosPush', () => {
  it('is unsupported on the website, where there is no native bridge', () => {
    expect(pushSupported()).toBe(false)
  })

  it('is supported only with both the app marker and the bridge', () => {
    w.__AIVORY_APP__ = { platform: 'ios' }
    expect(pushSupported()).toBe(false)
    shell()
    expect(pushSupported()).toBe(true)
  })

  it('the Mac app counts as supported through its own marker and registers as macos', async () => {
    w.__AIVORY_DESKTOP__ = { platform: 'macos' }
    w.__TAURI_INTERNALS__ = {
      invoke: vi.fn(async () => {
        window.dispatchEvent(new CustomEvent('aivory-push', { detail: { status: 'token', token: 'ef56', environment: 'production' } }))
      }),
    }
    expect(pushSupported()).toBe(true)
    await enablePush(['approvals'])
    expect(JSON.parse(authedFetch.mock.calls[0][1].body)).toEqual({ token: 'ef56', environment: 'production', platform: 'macos', kinds: ['approvals'] })
  })

  it('a refusal on the Mac points to System Settings', async () => {
    w.__AIVORY_DESKTOP__ = { platform: 'macos' }
    w.__TAURI_INTERNALS__ = { invoke: vi.fn(async () => void window.dispatchEvent(new CustomEvent('aivory-push', { detail: { status: 'denied' } }))) }
    await expect(enablePush()).rejects.toThrow(/System Settings/)
  })

  it('enabling asks the shell, registers the token with the chosen kinds, and remembers it', async () => {
    const invoke = shell({ status: 'granted' }, { status: 'token', token: 'ab12', environment: 'sandbox' })
    await enablePush(['approvals', 'mentions'])
    expect(invoke).toHaveBeenCalledWith('push_enable')
    const [url, init] = authedFetch.mock.calls[0]
    expect(url).toMatch(/\/api\/v1\/push\/devices$/)
    expect(init.method).toBe('PUT')
    expect(JSON.parse(init.body)).toEqual({ token: 'ab12', environment: 'sandbox', platform: 'ios', kinds: ['approvals', 'mentions'] })
    expect(pushEnabled()).toBe(true)
    expect(storedKinds()).toEqual(['approvals', 'mentions'])
  })

  it('a refusal in iOS settings is a clear error and nothing is registered', async () => {
    shell({ status: 'denied' })
    const err = await enablePush().catch((e) => e)
    expect(err).toBeInstanceOf(PushError)
    expect(err.reason).toBe('denied')
    expect(err.message).toMatch(/iOS Settings/)
    expect(authedFetch).not.toHaveBeenCalled()
    expect(pushEnabled()).toBe(false)
  })

  it('a backend failure leaves notifications off locally', async () => {
    shell({ status: 'token', token: 'ab12', environment: 'production' })
    authedFetch.mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({ detail: 'db down' }) })
    await expect(enablePush()).rejects.toThrow('db down')
    expect(pushEnabled()).toBe(false)
  })

  it('times out when the shell never answers', async () => {
    vi.useFakeTimers()
    try {
      shell()
      const p = enablePush().catch((e) => e)
      await vi.advanceTimersByTimeAsync(20_001)
      const err = await p
      expect(err.reason).toBe('timeout')
    } finally {
      vi.useRealTimers()
    }
  })

  it('changing kinds re-registers the device with the new list', async () => {
    shell({ status: 'token', token: 'ab12', environment: 'sandbox' })
    await enablePush()
    authedFetch.mockClear()
    await setPushKinds(['runs'])
    expect(JSON.parse(authedFetch.mock.calls[0][1].body).kinds).toEqual(['runs'])
    expect(storedKinds()).toEqual(['runs'])
  })

  it('disabling revokes this device on the server and forgets the token', async () => {
    shell({ status: 'token', token: 'ab12', environment: 'sandbox' })
    await enablePush()
    authedFetch.mockClear()
    await disablePush()
    const [url, init] = authedFetch.mock.calls[0]
    expect(url).toMatch(/\/api\/v1\/push\/devices\/revoke$/)
    expect(JSON.parse(init.body)).toEqual({ token: 'ab12' })
    expect(pushEnabled()).toBe(false)
  })

  it('on launch it does nothing unless notifications were switched on here', async () => {
    const invoke = shell({ status: 'token', token: 'ab12', environment: 'sandbox' })
    await refreshPushRegistration()
    expect(invoke).not.toHaveBeenCalled()
  })

  it('on launch it registers the fresh token', async () => {
    shell({ status: 'token', token: 'ab12', environment: 'sandbox' })
    await enablePush()
    shell({ status: 'token', token: 'cd34', environment: 'sandbox' })
    authedFetch.mockClear()
    await refreshPushRegistration()
    expect(JSON.parse(authedFetch.mock.calls[0][1].body).token).toBe('cd34')
    expect(localStorage.getItem('aivory_push_token')).toBe('cd34')
  })

  it('on launch, permission withdrawn in iOS switches it off on the server too', async () => {
    shell({ status: 'token', token: 'ab12', environment: 'sandbox' })
    await enablePush()
    shell({ status: 'denied' })
    authedFetch.mockClear()
    await refreshPushRegistration()
    expect(authedFetch.mock.calls[0][0]).toMatch(/revoke$/)
    expect(pushEnabled()).toBe(false)
  })

  it('on launch, a network failure never throws and keeps the registration', async () => {
    shell({ status: 'token', token: 'ab12', environment: 'sandbox' })
    await enablePush()
    authedFetch.mockRejectedValue(new Error('offline'))
    await expect(refreshPushRegistration()).resolves.toBeUndefined()
    expect(pushEnabled()).toBe(true)
  })
})

describe('pushOpenPath', () => {
  it('follows in-app paths only', async () => {
    const { pushOpenPath } = await import('./iosPush')
    expect(pushOpenPath({ url: '/inbox' })).toBe('/inbox')
    expect(pushOpenPath({ url: '//evil.com' })).toBeNull()
    expect(pushOpenPath({ url: 'https://evil.com' })).toBeNull()
    expect(pushOpenPath(null)).toBeNull()
  })

  it('sends the Live Activity token for this device once, and again only when it changes', async () => {
    shell()
    w.__TAURI_INTERNALS__ = { invoke: vi.fn(async (cmd: string) => (cmd === 'live_activity_token' ? 'cd34' : undefined)) }
    localStorage.setItem('aivory_push_token', 'ab12')
    await syncLiveActivityToken()
    await syncLiveActivityToken()
    const calls = authedFetch.mock.calls.filter((c) => String(c[0]).endsWith('/devices/live-activity'))
    expect(calls).toHaveLength(1)
    expect(JSON.parse((calls[0][1] as { body: string }).body)).toEqual({ token: 'ab12', live_activity_token: 'cd34' })
  })

  it('does nothing about the Live Activity when notifications are off or iOS issued no token', async () => {
    shell()
    w.__TAURI_INTERNALS__ = { invoke: vi.fn(async () => null) }
    await syncLiveActivityToken()
    localStorage.setItem('aivory_push_token', 'ab12')
    await syncLiveActivityToken()
    expect(authedFetch).not.toHaveBeenCalled()
  })
})
