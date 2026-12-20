/** Per-agent outbound switch (off by default). Proxy to avry-backend PUT /api/v1/whatsapp/outbound/agents/{agent_type}. */
import { NextRequest, NextResponse } from 'next/server'
import { AGENT_TYPE_IDS } from '@/lib/agentRoster'
import { ANY_MODULE, requirePaidPlan } from '@/lib/planGate'
import { asUser, callBackend, toResponseBody } from '@/lib/whatsappOutboundServer'

export const runtime = 'nodejs'

export async function PUT(req: NextRequest, ctx: { params: Promise<{ agent: string }> }) {
  const gate = await requirePaidPlan(req, ANY_MODULE)
  if (!gate.ok) return gate.response
  const { agent } = await ctx.params
  if (!(AGENT_TYPE_IDS as readonly string[]).includes(agent)) return NextResponse.json({ error: 'Unknown agent.' }, { status: 400 })
  const b = (await req.json().catch(() => ({}))) as { enabled?: unknown }
  if (typeof b.enabled !== 'boolean') return NextResponse.json({ error: 'enabled must be true or false.' }, { status: 400 })
  const r = toResponseBody(
    await callBackend(`/api/v1/whatsapp/outbound/agents/${encodeURIComponent(agent)}`, { method: 'PUT', headers: asUser(gate.token), body: { enabled: b.enabled } }),
    'Could not save the setting. Try again.',
  )
  return NextResponse.json(r.json, { status: r.status })
}
