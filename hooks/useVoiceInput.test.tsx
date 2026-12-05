// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { MIC_READY_FALLBACK_MS, MIC_WARM_MS, useVoiceInput } from "./useVoiceInput"

const track = { readyState: "live", stop: vi.fn(() => { track.readyState = "ended" }) }
const getUserMedia = vi.fn(async () => {
  track.readyState = "live"
  return { getTracks: () => [track] }
})

class FakeRecorder {
  static isTypeSupported = () => true
  state = "inactive"
  mimeType = "audio/webm"
  ondataavailable: unknown = null
  onstop: (() => void) | null = null
  start() { this.state = "recording" }
  stop() { this.state = "inactive"; void this.onstop?.() }
}

describe("useVoiceInput warm mic", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    getUserMedia.mockClear()
    track.stop.mockClear()
    vi.stubGlobal("MediaRecorder", FakeRecorder)
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia } })
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  const clip = async (hook: { current: ReturnType<typeof useVoiceInput> }) => {
    await act(async () => { await hook.current.start() })
    await act(async () => { hook.current.stop() })
  }

  it("reuses the open mic for the next clip and closes it after the warm period", async () => {
    const { result } = renderHook(() => useVoiceInput(() => {}))
    await clip(result)
    await clip(result)
    expect(getUserMedia).toHaveBeenCalledTimes(1)
    expect(track.stop).not.toHaveBeenCalled()
    act(() => { vi.advanceTimersByTime(MIC_WARM_MS) })
    expect(track.stop).toHaveBeenCalledTimes(1)
    await clip(result)
    expect(getUserMedia).toHaveBeenCalledTimes(2)
  })

  it("closes the mic at once when unmounted", async () => {
    const { result, unmount } = renderHook(() => useVoiceInput(() => {}))
    await clip(result)
    unmount()
    expect(track.stop).toHaveBeenCalled()
  })

  it("is not ready right away, and falls back to ready without a meter", async () => {
    const { result } = renderHook(() => useVoiceInput(() => {}))
    await act(async () => { await result.current.start() })
    expect(result.current.ready).toBe(false)
    act(() => { vi.advanceTimersByTime(MIC_READY_FALLBACK_MS) })
    expect(result.current.ready).toBe(true)
  })
})
