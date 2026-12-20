import { beforeEach, describe, expect, it } from "vitest"
import { clearCached, readCached, writeCached } from "./swrCache"

function stubStorage() {
  const store = new Map<string, string>()
  ;(globalThis as any).window = {}
  ;(globalThis as any).localStorage = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() { return store.size },
  }
}

describe("swrCache", () => {
  beforeEach(() => {
    stubStorage()
    clearCached()
  })

  it("returns what was last written, also after the memory copy is gone", () => {
    writeCached("rooms", [{ id: "a" }])
    expect(readCached("rooms")).toEqual([{ id: "a" }])
    expect(JSON.parse(localStorage.getItem("aivory_swr_rooms")!)).toEqual([{ id: "a" }])
  })

  it("clearCached drops the saved copy too", () => {
    writeCached("rooms", [1])
    clearCached()
    expect(localStorage.getItem("aivory_swr_rooms")).toBeNull()
    expect(readCached("rooms")).toBeNull()
  })

  it("is empty for an unknown key", () => {
    expect(readCached("nope")).toBeNull()
  })

  it("keeps one user's data out of another's", () => {
    localStorage.setItem("aivory_auth", JSON.stringify({ user: { id: "u1" } }))
    writeCached("rooms", ["u1-room"])
    expect(localStorage.getItem("aivory_swr_rooms__u_u1")).not.toBeNull()
    expect(localStorage.getItem("aivory_swr_rooms")).toBeNull()
  })

  it("does not store what is too big for storage", () => {
    writeCached("big", "x".repeat(300_000))
    expect(localStorage.length).toBe(0)
    expect(readCached("big")).toHaveLength(300_000)
  })
})
