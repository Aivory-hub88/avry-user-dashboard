/** The owner's own send/refusal history (no message text, no numbers). Proxy to avry-backend GET /api/v1/whatsapp/outbound/log. */
import { NextRequest, NextResponse } from 'next/server'
import { ANY_MODULE, requirePaidPlan } from '@/lib/planGate'
import { asUser, callBackend, toResponseBody } from '@/lib/whatsappOutboundServer'

export const runtime = 'nodejs'

export async function GET(req: NextRequest) {
  const gate = await requirePaidPlan(req, ANY_MODULE)
  if (!gate.ok) return gate.response
  const raw = Number(req.nextUrl.searchParams.get('limit') ?? 50)
  const limit = Number.isFinite(raw) ? Math.min(200, Math.max(1, Math.trunc(raw))) : 50
  const r = toResponseBody(await callBackend(`/api/v1/whatsapp/outbound/log?limit=${limit}`, { method: 'GET', headers: asUser(gate.token) }), 'Could not load the send history. Try again.')
  return NextResponse.json(r.json, { status: r.status })
}
