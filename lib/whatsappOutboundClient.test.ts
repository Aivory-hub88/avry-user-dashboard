import { describe, expect, it } from "vitest"
import { windowState } from "./whatsappOutboundClient"

const now = Date.parse("2026-12-20T12:00:00Z")

describe("windowState", () => {
  it("is open within 24h of the contact's last message", () => {
    expect(windowState("2026-12-20T00:00:01Z", now)).toBe("open")
  })
  it("is closed after 24h, with no message, or with a bad or future time", () => {
    expect(windowState("2026-12-19T11:59:59Z", now)).toBe("closed")
    expect(windowState(null, now)).toBe("closed")
    expect(windowState("junk", now)).toBe("closed")
    expect(windowState("2026-12-21T00:00:00Z", now)).toBe("closed")
  })
})
