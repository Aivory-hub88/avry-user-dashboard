/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, afterEach } from "vitest"
import { act, cleanup, renderHook, waitFor } from "@testing-library/react"

const api = vi.hoisted(() => ({ approvals: vi.fn(), runs: vi.fn() }))
vi.mock("@/lib/agentApprovals", () => ({
  APPROVALS_CHANGED_EVENT: "changed",
  listPendingApprovalsByAgent: api.approvals,
  resolveApproval: vi.fn(),
}))
vi.mock("@/lib/agentRuns", () => ({ listActiveRuns: api.runs }))

import { useActiveRuns } from "./useActiveRuns"
import { useAgentApprovals } from "./useAgentApprovals"

afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})

describe("a refresh that fails", () => {
  it("keeps the approvals already on screen and says it failed", async () => {
    api.approvals.mockResolvedValueOnce({ lex: [{ id: "a1" }] }).mockRejectedValueOnce(new Error("down"))
    const { result } = renderHook(() => useAgentApprovals())
    await waitFor(() => expect(result.current.total).toBe(1))
    act(() => result.current.refetch())
    await waitFor(() => expect(result.current.error).toBe(true))
    expect(result.current.total).toBe(1)
  })

  it("is not reported as nothing running", async () => {
    api.runs.mockRejectedValueOnce(new Error("down"))
    const { result } = renderHook(() => useActiveRuns())
    await waitFor(() => expect(result.current.loaded).toBe(true))
    expect(result.current.failed).toBe(true)
  })
})
