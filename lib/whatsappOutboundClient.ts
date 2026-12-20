"use client"

/** Browser helpers for the agent -> contact WhatsApp routes (contacts, per-agent switch, kill switch). */
import { BASE_PATH } from "@/lib/asset"
import { authedFetch } from "@/lib/deployAuth"

export type OutboundContact = {
  contact_id: string
  name: string | null
  /** Already masked by the backend; the full number is never sent to the browser. */
  masked_number: string
  opted_out: boolean
  /** Despite the name, the backend sends the time of the contact's last message to us. */
  window_open_until: string | null
  created_at: string | null
}

export type WindowState = "open" | "closed"

const DAY_MS = 24 * 60 * 60 * 1000

/** WhatsApp's free-form window: open for 24 hours after the contact last wrote to us. */
export function windowState(lastInboundAt: string | null, now: number = Date.now()): WindowState {
  if (!lastInboundAt) return "closed"
  const t = Date.parse(lastInboundAt)
  return Number.isFinite(t) && now - t < DAY_MS && now - t >= 0 ? "open" : "closed"
}

async function body(r: Response): Promise<Record<string, unknown>> {
  try {
    return (await r.json()) as Record<string, unknown>
  } catch {
    return {}
  }
}

async function check(r: Response, fallback: string): Promise<Record<string, unknown>> {
  const j = await body(r)
  if (!r.ok) throw new Error(typeof j.error === "string" && j.error ? j.error : fallback)
  return j
}

const url = (p: string) => `${BASE_PATH}/api/whatsapp/outbound/${p}`

export const outboundApi = {
  contacts: async (): Promise<OutboundContact[]> => {
    const j = await check(await authedFetch(url("contacts")), "Could not load your contacts. Try again.")
    return Array.isArray(j.contacts) ? (j.contacts as OutboundContact[]) : []
  },
  addContact: async (b: { name: string; number: string; opt_in_attested: boolean }): Promise<OutboundContact> => {
    const j = await check(await authedFetch(url("contacts"), { method: "POST", body: JSON.stringify(b) }), "Could not add the contact. Try again.")
    return j as unknown as OutboundContact
  },
  removeContact: async (id: string): Promise<void> => {
    await check(await authedFetch(url(`contacts/${encodeURIComponent(id)}`), { method: "DELETE" }), "Could not remove the contact. Try again.")
  },
  setAgent: async (agent: string, enabled: boolean): Promise<boolean> => {
    const j = await check(await authedFetch(url(`agents/${encodeURIComponent(agent)}`), { method: "PUT", body: JSON.stringify({ enabled }) }), "Could not save the setting. Try again.")
    return j.enabled === true
  },
  /** Whether this account may use the global kill switch (staff only). */
  canPause: async (): Promise<boolean> => {
    const r = await authedFetch(url("pause"))
    return r.ok && (await body(r)).allowed === true
  },
  setPaused: async (paused: boolean, reason?: string): Promise<void> => {
    await check(await authedFetch(url("pause"), { method: "PUT", body: JSON.stringify({ paused, reason }) }), "Could not change the kill switch. Try again.")
  },
}
