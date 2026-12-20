/**
 * Ask avry-backend to push a WhatsApp CRM event to the tenant's iPhones. Same server-to-server secret as
 * `runAgentTurn` (DASHBOARD_AGENT_TURN_TOKEN). A push is a nicety: this never throws and never waits long, so
 * a slow or missing push can not hold up the webhook. SERVER-ONLY.
 */
const BACKEND = (process.env.BACKEND_SERVICE_URL || 'http://avry-backend:8081').replace(/\/$/, '')

export type PushNote = { title: string; body: string; url?: string }

export async function notifyWhatsApp(tenantId: string, note: PushNote, f: typeof fetch = fetch): Promise<boolean> {
  const token = process.env.DASHBOARD_AGENT_TURN_TOKEN
  if (!token) return false
  try {
    const r = await f(`${BACKEND}/api/v1/push/internal/whatsapp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-agent-turn-token': token },
      body: JSON.stringify({ user_id: tenantId, title: note.title.slice(0, 80), body: note.body.slice(0, 140), ...(note.url ? { url: note.url } : {}) }),
      signal: AbortSignal.timeout(5_000),
    })
    return r.ok
  } catch (e) {
    console.error('[whatsapp push] failed:', (e as Error).message)
    return false
  }
}
