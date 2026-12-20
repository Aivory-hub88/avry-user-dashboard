/** Remove one contact an agent may message. Proxy to avry-backend DELETE /api/v1/whatsapp/contacts/{id}. */
import { NextRequest, NextResponse } from 'next/server'
import { ANY_MODULE, requirePaidPlan } from '@/lib/planGate'
import { asUser, callBackend, toResponseBody } from '@/lib/whatsappOutboundServer'

export const runtime = 'nodejs'

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const gate = await requirePaidPlan(req, ANY_MODULE)
  if (!gate.ok) return gate.response
  const { id } = await ctx.params
  const r = toResponseBody(
    await callBackend(`/api/v1/whatsapp/contacts/${encodeURIComponent(id)}`, { method: 'DELETE', headers: asUser(gate.token) }),
    'Could not remove the contact. Try again.',
  )
  return NextResponse.json(r.json, { status: r.status })
}
