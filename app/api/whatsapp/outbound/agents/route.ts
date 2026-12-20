/** Which agents may message contacts (off unless listed). Proxy to avry-backend GET /api/v1/whatsapp/outbound/agents. */
import { NextRequest, NextResponse } from 'next/server'
import { ANY_MODULE, requirePaidPlan } from '@/lib/planGate'
import { asUser, callBackend, toResponseBody } from '@/lib/whatsappOutboundServer'

export const runtime = 'nodejs'

export async function GET(req: NextRequest) {
  const gate = await requirePaidPlan(req, ANY_MODULE)
  if (!gate.ok) return gate.response
  const r = toResponseBody(await callBackend('/api/v1/whatsapp/outbound/agents', { method: 'GET', headers: asUser(gate.token) }), 'Could not load the agent settings. Try again.')
  return NextResponse.json(r.json, { status: r.status })
}
