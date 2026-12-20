/**
 * Server-side calls to avry-backend's WhatsApp outbound endpoints (contacts an agent may message, per-agent
 * switch, kill switch). The user's own JWT is forwarded for the owner endpoints; the kill switch uses the internal
 * token, which never leaves the server. SERVER-ONLY.
 */
const BACKEND = (process.env.BACKEND_SERVICE_URL || 'http://avry-backend:8081').replace(/\/$/, '')

export type BackendResult = { status: number; body: Record<string, unknown> }

/** The backend's `detail` (a string for our own errors, a list for request validation) as one readable line. */
export function backendMessage(body: Record<string, unknown>, fallback: string): string {
  const d = body.detail
  if (typeof d === 'string' && d.trim()) return d
  if (Array.isArray(d)) {
    const first = d[0] as { msg?: unknown } | undefined
    if (first && typeof first.msg === 'string') return first.msg
  }
  return fallback
}

export async function callBackend(
  path: string,
  init: { method: string; headers: Record<string, string>; body?: unknown },
  f: typeof fetch = fetch,
): Promise<BackendResult> {
  try {
    const r = await f(`${BACKEND}${path}`, {
      method: init.method,
      headers: { 'content-type': 'application/json', ...init.headers },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(15_000),
    })
    const body = (await r.json().catch(() => ({}))) as Record<string, unknown>
    return { status: r.status, body }
  } catch {
    return { status: 503, body: { detail: 'WhatsApp is unavailable right now. Try again.' } }
  }
}

export const asUser = (token: string) => ({ Authorization: `Bearer ${token}` })

/** Turns a backend answer into the dashboard's `{error}` shape, passing success bodies through. */
export function toResponseBody(r: BackendResult, fallback: string): { status: number; json: Record<string, unknown> } {
  if (r.status >= 200 && r.status < 300) return { status: r.status, json: r.body }
  // A 5xx detail may be internal; show only our fallback for it.
  const error = r.status >= 500 ? fallback : backendMessage(r.body, fallback)
  return { status: r.status, json: { error } }
}
