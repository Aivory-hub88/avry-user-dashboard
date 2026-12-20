/** Whether agent -> contact sends are paused for everyone. Proxy to avry-backend GET /api/v1/whatsapp/outbound/state. */
import { NextRequest, NextResponse } from 'next/server'
import { ANY_MODULE, requirePaidPlan } from '@/lib/planGate'
import { asUser, callBackend, toResponseBody } from '@/lib/whatsappOutboundServer'

export const runtime = 'nodejs'

export async function GET(req: NextRequest) {
  const gate = await requirePaidPlan(req, ANY_MODULE)
  if (!gate.ok) return gate.response
  const r = toResponseBody(await callBackend('/api/v1/whatsapp/outbound/state', { method: 'GET', headers: asUser(gate.token) }), 'Could not read the outbound state. Try again.')
  return NextResponse.json(r.json, { status: r.status })
}
