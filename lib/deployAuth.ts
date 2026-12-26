/**
 * Authenticated fetch for the deployable-agent APIs.
 *
 * Backend access tokens expire after 60 minutes and the dashboard has no
 * global auto-refresh, so any deploy click >60min after the last refresh
 * used to fail with "Invalid or expired token". This wrapper retries once
 * after exchanging the stored refresh_token via /api/v1/auth/refresh
 * (30-day sliding server-side session — active users stay logged in).
 *
 * This is the one choke point every authenticated data module in the
 * dashboard goes through (agent approvals, deployments, memory, profiles,
 * MCP servers, tool scope, workflow credentials, report storage, and more —
 * see the import list). When the *server* explicitly rejects the refresh
 * token (not a network blip — a real response saying it's invalid or the
 * session is gone), this used to just return null and let the caller re-try
 * the original 401 next time with the exact same dead token: no logout, no
 * localStorage cleanup, no redirect. Every poller in the app (approvals
 * every 60s, deployments, thread activity, …) would then hammer
 * /api/v1/auth/refresh forever with a token the backend will never accept
 * again, the only visible symptom being "Could not load approvals" with a
 * retry button that can never succeed. Confirmed live: avry-backend logs
 * showed a steady stream of "Token refresh failed: Invalid or expired
 * refresh token" from many concurrent sessions, each retried indefinitely.
 */

import { AuthManager } from './authManager'
import { syncAccessTokenCookies } from './accessCookies'

const BACKEND_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL || 'https://backend.aivory.id'

const SESSION_KEY = 'aivory_auth'

function readSession(): any | null {
  if (typeof localStorage === 'undefined') return null
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

function currentToken(): string | null {
  return AuthManager.getAccessToken() || readSession()?.access_token || null
}

// Guards against every poller that hits a dead session in the same tick
// (approvals, deployments, thread activity, …) each independently redirecting
// — only the first one to confirm the refresh token is truly dead acts on it.
let sessionInvalidated = false

function handleDeadSession() {
  if (sessionInvalidated) return
  sessionInvalidated = true
  // Dynamic import avoids a module cycle risk (lib/auth.ts is imported all
  // over the app; this file should stay a leaf) and keeps this cold path
  // out of every authedFetch call's synchronous work.
  import('./auth').then(({ logout }) => logout('expired')).catch(() => {
    // logout() itself only touches localStorage + does a location redirect,
    // so this catch is just defence against the dynamic import failing to
    // resolve at all (e.g. mid-navigation teardown) — nothing to recover.
  })
}

// The refresh token the server last refused. Asking again with it can only
// fail, and a burst of refused sign-ins can get the visitor's address blocked.
let refusedToken: string | null = null

let refreshInFlight: Promise<string | null> | null = null

/** One refresh at a time: everything that needs a new token shares it. */
function tryRefresh(): Promise<string | null> {
  if (!refreshInFlight) {
    refreshInFlight = refreshOnce().finally(() => {
      refreshInFlight = null
    })
  }
  return refreshInFlight
}

async function refreshOnce(): Promise<string | null> {
  const refreshToken = readSession()?.refresh_token
  if (!refreshToken || refreshToken === refusedToken) return null
  let res: Response
  try {
    res = await fetch(`${BACKEND_URL}/api/v1/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: refreshToken }),
    })
  } catch {
    // Network-level failure (offline, DNS blip, backend restart mid-request)
    // says nothing about whether the refresh token itself is still good —
    // never treat this as "log the user out".
    return null
  }
  if (res.status !== 401 && res.status !== 400 && !res.ok) {
    // A 5xx or a rate limit is the server's trouble, not a verdict on the
    // session: keep it and let a later request try again.
    return null
  }
  if (!res.ok) {
    // The server actually looked at this refresh token and rejected it —
    // expired past its 7-day window, the session row is gone, or it was
    // signed under a JWT_SECRET the backend no longer honours. Retrying with
    // the same token later cannot succeed, so this is the one place that
    // gets to declare the session genuinely dead rather than leaving every
    // caller to silently retry it forever.
    refusedToken = refreshToken
    handleDeadSession()
    return null
  }
  const tokens = await res.json()
  if (!tokens?.access_token) return null
  // Signed out, or signed in again, while we were asking: leave that alone.
  const session = readSession()
  if (session?.refresh_token !== refreshToken) return null
  session.access_token = tokens.access_token
  if (tokens.refresh_token) session.refresh_token = tokens.refresh_token
  localStorage.setItem(SESSION_KEY, JSON.stringify(session))
  // keep the cross-port fallback token in sync too
  localStorage.setItem('auth_token', tokens.access_token)
  // ...and the landing's cookies, which server routes read and
  // AuthManager.getAccessToken() prefers over localStorage.
  syncAccessTokenCookies(tokens.access_token)
  return tokens.access_token
}

function tokenExpiresInMs(token: string | null): number | null {
  if (!token) return null
  try {
    const part = token.split('.')[1]
    if (!part) return null
    const json = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/')))
    return typeof json.exp === 'number' ? json.exp * 1000 - Date.now() : null
  } catch {
    return null
  }
}

/**
 * Silent, proactive refresh: exchange the refresh token while the access token
 * is still valid (or already expired) so nothing downstream ever sees a stale
 * token. Server routes read the access-token cookie directly and cannot retry,
 * so without this a returning user hit silent 401s until some unrelated
 * authedFetch happened to refresh. No-op when there is no session or the
 * token has plenty of life left. The session only ends on an explicit logout
 * or when the server itself rejects the refresh token.
 */
export function keepSessionFresh(minRemainingMs = 30 * 60_000): Promise<string | null> {
  const session = readSession()
  if (!session?.refresh_token) return Promise.resolve(null)
  const remaining = tokenExpiresInMs(currentToken())
  if (remaining !== null && remaining > minRemainingMs) return Promise.resolve(null)
  return tryRefresh()
}

const inFlightGets = new Map<string, Promise<Response>>()

/**
 * Identical GETs issued at the same moment (the console mounts several hooks that each ask for
 * credits or approvals) share one request; every caller gets its own clone of the response.
 * On a weak connection this keeps the duplicates from queueing ahead of the calls that differ.
 */
export function authedFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const method = (init.method || 'GET').toUpperCase()
  if (method !== 'GET' || init.signal || init.body || init.headers) return authedFetchOnce(input, init)
  const pending = inFlightGets.get(input)
  if (pending) return pending.then((r) => r.clone())
  const p = authedFetchOnce(input, init)
  inFlightGets.set(input, p)
  const clear = () => {
    if (inFlightGets.get(input) === p) inFlightGets.delete(input)
  }
  p.then(clear, clear)
  return p.then((r) => r.clone())
}

async function authedFetchOnce(
  input: string,
  init: RequestInit = {}
): Promise<Response> {
  // A FormData body needs the browser's own multipart boundary in
  // Content-Type — forcing application/json here would break the upload.
  const isFormData = typeof FormData !== 'undefined' && init.body instanceof FormData
  const doFetch = (token: string | null) =>
    fetch(input, {
      ...init,
      headers: {
        ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
        ...(init.headers || {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    })

  const token = currentToken()
  let res = await doFetch(token)
  if (res.status === 401) {
    if (token && !readSession()?.refresh_token) {
      // A rejected access token with no refresh token to trade in (e.g. a
      // session carried over from the landing's cookie) can never recover:
      // say so once, instead of leaving every page on a bare 401.
      handleDeadSession()
      return res
    }
    // Another request may have renewed the token while this one was out.
    const latest = currentToken()
    const fresh = latest && latest !== token ? latest : await tryRefresh()
    if (fresh) res = await doFetch(fresh)
  }
  return res
}
