// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const voice = vi.hoisted(() => ({
  state: "idle" as "idle" | "recording" | "transcribing",
  supported: true,
  ready: true,
  start: vi.fn(),
  stop: vi.fn(),
  cancel: vi.fn(),
  getLevel: () => 0,
}))
vi.mock("@/hooks/useVoiceInput", () => ({ useVoiceInput: () => voice }))
vi.mock("./MicWaveform", () => ({ default: () => null }))

import MicButton, { RELEASE_TAIL_MS } from "./MicButton"

const holdAltSpace = () =>
  act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space", key: " ", altKey: true })) })
const blur = () => act(() => { window.dispatchEvent(new Event("blur")) })

describe("MicButton hold-to-talk on window blur", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    voice.state = "idle"
    voice.start.mockClear()
    voice.stop.mockClear()
    voice.cancel.mockClear()
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it("drops a hold interrupted before the mic started, and says what to do", () => {
    const onError = vi.fn()
    render(<MicButton onText={() => {}} onError={onError} />)
    holdAltSpace()
    act(() => { vi.advanceTimersByTime(1000) })
    blur()
    expect(voice.cancel).toHaveBeenCalledTimes(1)
    expect(voice.stop).not.toHaveBeenCalled()
    expect(onError).toHaveBeenCalledWith(expect.stringContaining("hold again"))
  })

  it("still sends what was recorded when focus is lost mid-recording", () => {
    const onError = vi.fn()
    const view = render(<MicButton onText={() => {}} onError={onError} />)
    holdAltSpace()
    voice.state = "recording"
    view.rerender(<MicButton onText={() => {}} onError={onError} />)
    act(() => { vi.advanceTimersByTime(1000) })
    blur()
    act(() => { vi.advanceTimersByTime(RELEASE_TAIL_MS) })
    expect(voice.stop).toHaveBeenCalledTimes(1)
    expect(voice.cancel).not.toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()
  })

  it("records a little past the release, and a quick re-press continues the clip", () => {
    const view = render(<MicButton onText={() => {}} />)
    const letGo = () => act(() => { window.dispatchEvent(new KeyboardEvent("keyup", { code: "Space", key: " " })) })
    holdAltSpace()
    voice.state = "recording"
    view.rerender(<MicButton onText={() => {}} />)
    act(() => { vi.advanceTimersByTime(1000) })
    letGo()
    act(() => { vi.advanceTimersByTime(RELEASE_TAIL_MS - 1) })
    expect(voice.stop).not.toHaveBeenCalled()
    holdAltSpace()
    act(() => { vi.advanceTimersByTime(1000) })
    expect(voice.stop).not.toHaveBeenCalled()
    letGo()
    act(() => { vi.advanceTimersByTime(RELEASE_TAIL_MS) })
    expect(voice.stop).toHaveBeenCalledTimes(1)
    expect(voice.start).toHaveBeenCalledTimes(1)
  })
})
