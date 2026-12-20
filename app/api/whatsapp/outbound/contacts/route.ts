/**
 * People the owner's agents may message on WhatsApp (phase 4 of docs/whatsapp-outbound-contacts-design.md).
 * Thin proxy to avry-backend GET/POST /api/v1/whatsapp/contacts with the user's JWT. The backend returns the number
 * already masked and enforces the opt-in statement, duplicates and limits; nothing here decides policy.
 */
import { NextRequest, NextResponse } from 'next/server'
import { ANY_MODULE, requirePaidPlan } from '@/lib/planGate'
import { asUser, callBackend, toResponseBody } from '@/lib/whatsappOutboundServer'

export const runtime = 'nodejs'

export async function GET(req: NextRequest) {
  const gate = await requirePaidPlan(req, ANY_MODULE)
  if (!gate.ok) return gate.response
  const r = toResponseBody(await callBackend('/api/v1/whatsapp/contacts', { method: 'GET', headers: asUser(gate.token) }), 'Could not load your contacts. Try again.')
  return NextResponse.json(r.json, { status: r.status })
}

export async function POST(req: NextRequest) {
  const gate = await requirePaidPlan(req, ANY_MODULE)
  if (!gate.ok) return gate.response
  const b = (await req.json().catch(() => ({}))) as { name?: unknown; number?: unknown; opt_in_attested?: unknown }
  if (typeof b.name !== 'string' || typeof b.number !== 'string') return NextResponse.json({ error: 'Give a name and a number.' }, { status: 400 })
  // Only an explicit `true` counts; the backend refuses anything else too.
  const r = toResponseBody(
    await callBackend('/api/v1/whatsapp/contacts', { method: 'POST', headers: asUser(gate.token), body: { name: b.name, number: b.number, opt_in_attested: b.opt_in_attested === true } }),
    'Could not add the contact. Try again.',
  )
  return NextResponse.json(r.json, { status: r.status })
}
