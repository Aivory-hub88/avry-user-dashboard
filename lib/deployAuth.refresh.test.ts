import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const logout = vi.fn()
vi.mock("./auth", () => ({ logout: (...a: unknown[]) => logout(...a) }))

const g = globalThis as any
let store: Map<string, string>
let refreshes: number
/** What the backend answers to a refresh; "fresh" is then the only valid token. */
let onRefresh: () => Response | Promise<Response>

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const settle = () => new Promise((r) => setTimeout(r, 5))
const saved = () => JSON.parse(store.get("aivory_auth")!)

async function load() {
  vi.resetModules()
  return import("./deployAuth")
}

beforeEach(() => {
  store = new Map([["aivory_auth", JSON.stringify({ access_token: "old", refresh_token: "r1" })]])
  g.window = {}
  g.document = { cookie: "" }
  g.localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  }
  refreshes = 0
  logout.mockReset()
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: any = {}) => {
    await new Promise((r) => setTimeout(r, 1))
    if (url.endsWith("/auth/refresh")) {
      refreshes++
      return onRefresh()
    }
    return json({}, init.headers?.Authorization === "Bearer fresh" ? 200 : 401)
  }))
})

afterEach(() => {
  vi.unstubAllGlobals()
  delete g.window
  delete g.document
  delete g.localStorage
})

const urls = ["/a", "/b", "/c", "/d", "/e", "/f"]

describe("refreshing the session", () => {
  it("asks once for many requests that fail together", async () => {
    onRefresh = () => json({ access_token: "fresh" })
    const { authedFetch, keepSessionFresh } = await load()
    const all = await Promise.all([keepSessionFresh(), ...urls.map((u) => authedFetch(u))])
    expect(all.slice(1).map((r: any) => r.status)).toEqual(urls.map(() => 200))
    expect(refreshes).toBe(1)
  })

  it("never sends a refused refresh token again, even when the session is kept", async () => {
    onRefresh = () => json({ detail: "expired" }, 401)
    const { authedFetch, keepSessionFresh } = await load()
    await Promise.all(urls.map((u) => authedFetch(u)))
    await settle()
    expect((await authedFetch("/later")).status).toBe(401)
    await keepSessionFresh()
    expect(refreshes).toBe(1)
    expect(logout).toHaveBeenCalledTimes(1)
    expect(logout).toHaveBeenCalledWith("expired")
  })

  it("tries again after a new sign-in", async () => {
    onRefresh = () => json({}, 401)
    const { authedFetch } = await load()
    await authedFetch("/a")
    store.set("aivory_auth", JSON.stringify({ access_token: "old2", refresh_token: "r2" }))
    onRefresh = () => json({ access_token: "fresh" })
    expect((await authedFetch("/a")).status).toBe(200)
    expect(refreshes).toBe(2)
  })

  it("keeps the session when the backend is only having trouble", async () => {
    onRefresh = () => json({}, 500)
    const { authedFetch } = await load()
    expect((await authedFetch("/a")).status).toBe(401)
    await settle()
    expect(logout).not.toHaveBeenCalled()
    onRefresh = () => json({ access_token: "fresh" })
    expect((await authedFetch("/a")).status).toBe(200)
  })

  it("uses the new token when a slow request fails after the refresh", async () => {
    onRefresh = () => json({ access_token: "fresh" })
    const { authedFetch } = await load()
    const base = g.fetch
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: any) => {
      if (url === "/slow" && init.headers.Authorization === "Bearer old") await new Promise((r) => setTimeout(r, 30))
      return base(url, init)
    }))
    const [slow] = await Promise.all([authedFetch("/slow"), authedFetch("/a")])
    expect(slow.status).toBe(200)
    expect(refreshes).toBe(1)
  })

  it("does not bring back a session that was signed out during the refresh", async () => {
    onRefresh = () => {
      store.delete("aivory_auth")
      return json({ access_token: "fresh" })
    }
    const { authedFetch } = await load()
    expect((await authedFetch("/a")).status).toBe(401)
    expect(store.has("aivory_auth")).toBe(false)
  })
})
