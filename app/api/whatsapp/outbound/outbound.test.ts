import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

let account = "user"
vi.mock("@/lib/planGate", () => ({ ANY_MODULE: "*", requirePaidPlan: async () => ({ ok: true, user: { user_id: "t1" }, token: "jwt-1" }) }))
vi.mock("@/lib/serverAuth", () => ({ getAuthUser: () => ({ user_id: "t1", account_type: account }) }))

import { GET as listContacts, POST as addContact } from "./contacts/route"
import { DELETE as removeContact } from "./contacts/[id]/route"
import { PUT as setAgent } from "./agents/[agent]/route"
import { GET as canPause, PUT as pause } from "./pause/route"

const calls: { url: string; init: RequestInit }[] = []
let reply: { status: number; body: unknown } = { status: 200, body: {} }

beforeEach(() => {
  calls.length = 0
  account = "user"
  reply = { status: 200, body: {} }
  process.env.DASHBOARD_AGENT_TURN_TOKEN = "internal-secret"
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    return new Response(JSON.stringify(reply.body), { status: reply.status })
  })
})

const req = (method: string, b?: unknown) => new NextRequest("http://x.test/dashboard/api/whatsapp/outbound/x", { method, body: b === undefined ? undefined : JSON.stringify(b) })
const hdr = (i: number) => calls[i].init.headers as Record<string, string>

describe("whatsapp outbound proxies", () => {
  it("lists contacts with the user's JWT and returns the masked list untouched", async () => {
    reply.body = { contacts: [{ contact_id: "c1", name: "Samuel", masked_number: "+62••••7890" }] }
    const r = await listContacts(req("GET"))
    expect((await r.json()).contacts[0].masked_number).toBe("+62••••7890")
    expect(calls[0].url).toMatch(/\/api\/v1\/whatsapp\/contacts$/)
    expect(hdr(0).Authorization).toBe("Bearer jwt-1")
  })

  it("only an explicit true counts as the opt-in statement", async () => {
    await addContact(req("POST", { name: "Samuel", number: "+628123456789", opt_in_attested: "yes" }))
    expect(JSON.parse(calls[0].init.body as string).opt_in_attested).toBe(false)
    await addContact(req("POST", { name: "Samuel", number: "+628123456789", opt_in_attested: true }))
    expect(JSON.parse(calls[1].init.body as string)).toEqual({ name: "Samuel", number: "+628123456789", opt_in_attested: true })
  })

  it("passes the backend's refusal text through, but hides 5xx details", async () => {
    reply = { status: 409, body: { detail: "This number is already one of your contacts." } }
    const dup = await addContact(req("POST", { name: "S", number: "+628123456789", opt_in_attested: true }))
    expect(dup.status).toBe(409)
    expect((await dup.json()).error).toMatch(/already/)
    reply = { status: 500, body: { detail: "Traceback secret" } }
    const bad = await listContacts(req("GET"))
    expect(JSON.stringify(await bad.json())).not.toMatch(/Traceback/)
  })

  it("deletes a contact by id", async () => {
    await removeContact(req("DELETE"), { params: Promise.resolve({ id: "c1" }) })
    expect(calls[0].init.method).toBe("DELETE")
    expect(calls[0].url).toMatch(/contacts\/c1$/)
  })

  it("switches one agent; unknown agents and non-booleans never reach the backend", async () => {
    expect((await setAgent(req("PUT", { enabled: true }), { params: Promise.resolve({ agent: "nope" }) })).status).toBe(400)
    expect((await setAgent(req("PUT", { enabled: "true" }), { params: Promise.resolve({ agent: "leads_qualifier" }) })).status).toBe(400)
    expect(calls).toHaveLength(0)
    reply.body = { agent_type: "leads_qualifier", enabled: true }
    expect((await (await setAgent(req("PUT", { enabled: true }), { params: Promise.resolve({ agent: "leads_qualifier" }) })).json()).enabled).toBe(true)
    expect(calls[0].url).toMatch(/outbound\/agents\/leads_qualifier$/)
  })

  it("the kill switch is staff-only and uses the internal token, never the user's", async () => {
    expect((await (await canPause(req("GET"))).json()).allowed).toBe(false)
    expect((await pause(req("PUT", { paused: true }))).status).toBe(403)
    expect(calls).toHaveLength(0)
    account = "superadmin"
    expect((await (await canPause(req("GET"))).json()).allowed).toBe(true)
    expect((await pause(req("PUT", { paused: true, reason: "quality dropped" }))).status).toBe(200)
    expect(hdr(0)["x-agent-turn-token"]).toBe("internal-secret")
    expect(hdr(0).Authorization).toBeUndefined()
    expect(JSON.parse(calls[0].init.body as string)).toEqual({ paused: true, reason: "quality dropped" })
  })

  it("the kill switch refuses when the server has no internal token", async () => {
    account = "superadmin"
    delete process.env.DASHBOARD_AGENT_TURN_TOKEN
    expect((await pause(req("PUT", { paused: true }))).status).toBe(503)
  })
})

import { GET as listAgents } from "./agents/route"
import { GET as readLog } from "./log/route"
import { GET as readState } from "./state/route"

describe("whatsapp outbound read proxies", () => {
  it("reads agent switches, state and log with the user's JWT", async () => {
    reply.body = { agents: { leads_qualifier: true } }
    expect((await (await listAgents(req("GET"))).json()).agents.leads_qualifier).toBe(true)
    reply.body = { paused: true, reason: "quality", at: null }
    expect((await (await readState(req("GET"))).json()).paused).toBe(true)
    reply.body = { entries: [] }
    await readLog(new NextRequest("http://x.test/dashboard/api/whatsapp/outbound/log?limit=9999"))
    expect(calls.map((c) => c.url.replace(/^.*\/api\/v1/, ""))).toEqual(["/whatsapp/outbound/agents", "/whatsapp/outbound/state", "/whatsapp/outbound/log?limit=200"])
    expect(calls.every((c) => (c.init.headers as Record<string, string>).Authorization === "Bearer jwt-1")).toBe(true)
  })
})
