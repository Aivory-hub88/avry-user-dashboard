import { describe, expect, it } from "vitest"
import { distanceFromBottom, GESTURE_MS, isNearBottom, nextStick } from "./useOpenAtBottom"

const geo = (scrollTop: number, scrollHeight = 2000, clientHeight = 700) => ({ scrollTop, scrollHeight, clientHeight })

describe("useOpenAtBottom rules", () => {
  it("measures the distance from the bottom", () => {
    expect(distanceFromBottom(geo(1300))).toBe(0)
    expect(distanceFromBottom(geo(0))).toBe(1300)
  })

  it("counts the last 120px as the bottom", () => {
    expect(isNearBottom(geo(1200))).toBe(true)
    expect(isNearBottom(geo(1100))).toBe(false)
  })

  it("ignores the scroll event of our own pin", () => {
    // The pin landed on 1300; content then grew, so the gap looks big, but nobody scrolled.
    expect(nextStick(true, geo(1300, 3000), 1300, 0, 10_000)).toBe(true)
  })

  it("ignores a system scroll with no finger on the thread (the list reset to 0)", () => {
    expect(nextStick(true, geo(0), 1300, 0, 10_000)).toBe(true)
    expect(nextStick(true, geo(0), 1300, 10_000 - GESTURE_MS - 1, 10_000)).toBe(true)
  })

  it("lets a reader scroll up to read", () => {
    expect(nextStick(true, geo(400), 1300, 9_900, 10_000)).toBe(false)
  })

  it("follows again once the reader is back at the bottom", () => {
    expect(nextStick(false, geo(1290), 1300, 9_900, 10_000)).toBe(true)
  })
})
