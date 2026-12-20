/**
 * Approvals for "send this WhatsApp message to this contact". Unlike tool-call approvals these live in
 * avry-backend (/api/v1/whatsapp/outbound/approvals, JWT), not in the Cerveau gateway: the backend holds
 * the exact message, binds the approval to it by hash and spends it once. The card shows the contact's
 * NAME — the number never reaches the browser.
 */
import { authedFetch } from './deployAuth'

const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || 'https://backend.aivory.id'
const BASE = `${BACKEND_URL}/api/v1/whatsapp/outbound/approvals`

export interface ContactApproval {
  approval_id: string
  agent_type: string
  contact_id: string
  contact_name: string | null
  status: 'pending' | 'approved' | 'rejected' | 'expired' | 'used' | string
  text: string | null
  template: { name: string; language: string; params: string[] } | null
  estimate: { currency: string; amount: number; route: 'text' | 'template'; note?: string } | null
  created_at: string
  expires_at: string
  result: { status: 'sent' | 'failed' | 'rejected' | 'cancelled'; code: string | null } | null
}

export type ContactDecisionOutcome = {
  status: 'sent' | 'rejected' | 'failed' | 'cancelled' | 'pending'
  code?: string
  /** What the owner is told, in the owner's language. Only "sent" ever means it was sent. */
  reply?: string
}

export async function listContactApprovals(): Promise<ContactApproval[]> {
  const res = await authedFetch(BASE)
  if (!res.ok) throw new Error(`Failed to load contact approvals (${res.status})`)
  return (await res.json()).approvals ?? []
}

async function post(id: string, body: Record<string, unknown>): Promise<Response> {
  return authedFetch(`${BASE}/${encodeURIComponent(id)}/decision`, { method: 'POST', body: JSON.stringify(body) })
}

export async function decideContactApproval(id: string, decision: 'approve' | 'reject'): Promise<ContactDecisionOutcome> {
  const res = await post(id, { decision })
  if (!res.ok) throw new Error(`Failed to decide (${res.status})`)
  return res.json()
}

/** Changes the wording; the card stays pending and has to be approved again. */
export async function editContactApproval(id: string, text: string): Promise<ContactApproval> {
  const res = await post(id, { decision: 'edit', text })
  if (!res.ok) throw new Error(`Failed to edit (${res.status})`)
  return (await res.json()).approval
}

export function formatRupiah(amount: number): string {
  return `Rp${amount.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}
