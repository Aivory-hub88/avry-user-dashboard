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
  last_inbound_at: string | null
  /** Server-computed 24h window. */
  window_open: boolean
  created_at: string | null
}

export type LogEntry = {
  id: string
  created_at: string
  agent_type: string | null
  contact_id: string | null
  /** null once the contact was deleted. */
  contact_name: string | null
  status: string
  code: string | null
  kind: string | null
  template: string | null
}

export type OutboundState = { paused: boolean; reason: string | null; at: string | null }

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
  /** Agents that may message contacts; an agent that is absent is off. */
  agents: async (): Promise<Record<string, boolean>> => {
    const j = await check(await authedFetch(url("agents")), "Could not load the agent settings. Try again.")
    return (j.agents && typeof j.agents === "object" ? j.agents : {}) as Record<string, boolean>
  },
  log: async (limit = 50): Promise<LogEntry[]> => {
    const j = await check(await authedFetch(url(`log?limit=${limit}`)), "Could not load the send history. Try again.")
    return Array.isArray(j.entries) ? (j.entries as LogEntry[]) : []
  },
  state: async (): Promise<OutboundState> => {
    const j = await check(await authedFetch(url("state")), "Could not read the outbound state. Try again.")
    return { paused: j.paused === true, reason: typeof j.reason === "string" ? j.reason : null, at: typeof j.at === "string" ? j.at : null }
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
