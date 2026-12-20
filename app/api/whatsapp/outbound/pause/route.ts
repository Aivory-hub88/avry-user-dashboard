/**
 * Kill switch for agent -> contact WhatsApp sends. It is GLOBAL: avry-backend's PUT /internal/outbound/pause stops
 * every tenant on the shared Aivory number, so it is staff-only here, and it authenticates with the internal token,
 * which never reaches the browser. GET only says whether the caller may use the switch (the backend has no endpoint
 * to read the current state).
 */
import { NextRequest, NextResponse } from 'next/server'
import { getAuthUser } from '@/lib/serverAuth'
import { isSuperAdminAccount } from '@/lib/tiers'
import { callBackend, toResponseBody } from '@/lib/whatsappOutboundServer'

export const runtime = 'nodejs'

function staff(req: NextRequest): boolean {
  try {
    return isSuperAdminAccount(getAuthUser(req)?.account_type)
  } catch {
    return false
  }
}

export async function GET(req: NextRequest) {
  return NextResponse.json({ allowed: staff(req) })
}

export async function PUT(req: NextRequest) {
  if (!staff(req)) return NextResponse.json({ error: 'Only Aivory staff can pause outbound for everyone.' }, { status: 403 })
  const token = process.env.DASHBOARD_AGENT_TURN_TOKEN
  if (!token) return NextResponse.json({ error: 'The kill switch is not configured on this server.' }, { status: 503 })
  const b = (await req.json().catch(() => ({}))) as { paused?: unknown; reason?: unknown }
  if (typeof b.paused !== 'boolean') return NextResponse.json({ error: 'paused must be true or false.' }, { status: 400 })
  const reason = typeof b.reason === 'string' && b.reason.trim() ? b.reason.trim().slice(0, 200) : undefined
  const r = toResponseBody(
    await callBackend('/api/v1/whatsapp/internal/outbound/pause', { method: 'PUT', headers: { 'x-agent-turn-token': token }, body: { paused: b.paused, ...(reason ? { reason } : {}) } }),
    'Could not change the kill switch. Try again.',
  )
  return NextResponse.json(r.json, { status: r.status })
}
