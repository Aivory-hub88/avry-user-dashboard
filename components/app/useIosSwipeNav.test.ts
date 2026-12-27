import { describe, expect, it } from "vitest"
import { swipeTarget } from "./useIosSwipeNav"

describe("swipeTarget", () => {
  it("moves between dock tabs by direction", () => {
    expect(swipeTarget("/inbox", -90, false)).toEqual({ kind: "tab", href: "/crm" })
    expect(swipeTarget("/inbox", 90, false)).toEqual({ kind: "tab", href: "/console" })
    expect(swipeTarget("/crm/123", -90, false)).toEqual({ kind: "tab", href: "/workspace" })
  })
  it("goes back from a page inside a tab instead of to the neighbouring tab", () => {
    expect(swipeTarget("/crm/deal/123", 90, true)).toEqual({ kind: "back" })
    expect(swipeTarget("/crm/deal/123", 90, false)).toBeNull()
  })
  it("stops at the first and last tab", () => {
    expect(swipeTarget("/console", 90, true)).toBeNull()
    expect(swipeTarget("/workspace", -90, false)).toBeNull()
  })
  it("goes back from the left edge on other pages, and only from the edge", () => {
    expect(swipeTarget("/agents", 90, true)).toEqual({ kind: "back" })
    expect(swipeTarget("/agents", 90, false)).toBeNull()
    expect(swipeTarget("/settings", -90, true)).toBeNull()
  })
})
