/**
 * @vitest-environment jsdom
 * A collapsed rail: red counter on the avatar, and only new arrivals float in.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest"
import { render, screen, act, fireEvent, cleanup } from "@testing-library/react"

vi.mock("next/image", () => ({ default: () => null }))
vi.mock("next/link", () => ({ default: ({ children }: { children: React.ReactNode }) => <a>{children}</a> }))
vi.mock("@/hooks/useWorkspaceAwareness", () => ({ useWorkspaceAwareness: () => [] }))
vi.mock("@/components/office/MemoryModal", () => ({ MemoryModal: () => null }))

import AgentRail from "./AgentRail"
import { SETTLE_MS, AUTO_DISMISS_MS } from "./FloatingNotifications"
import type { Notification } from "@/types/notifications"

const reply = (n: number): Notification => ({
  id: `activity:s${n}`, kind: "activity", agentType: "autonomous", sessionId: `s${n}`, title: `Thread ${n}`, updatedAt: n,
} as unknown as Notification)

const rail = (items: Notification[], collapsed = true) => (
  <AgentRail
    workspaceId={null}
    agentTarget="autonomous"
    notifications={items}
    feed={{ autonomous: items }}
    collapsed={collapsed}
    approvalsError={false}
    onRetryApprovals={() => {}}
    onOpenThread={() => {}}
    deployments={[]}
  />
)
const tick = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })

beforeEach(() => vi.useFakeTimers())
afterEach(() => { cleanup(); vi.useRealTimers() })

describe("collapsed rail notifications", () => {
  it("counts what is waiting but does not float what was already there", () => {
    render(rail([reply(1), reply(2)]))
    tick(SETTLE_MS)
    expect(screen.getByRole("button", { name: "2 notifications, expand panel" }).textContent).toContain("2")
    expect(screen.queryByText("New reply in “Thread 1”")).toBeNull()
  })

  it("floats a new reply, then dismisses it by itself", () => {
    const view = render(rail([reply(1)]))
    tick(SETTLE_MS)
    view.rerender(rail([reply(1), reply(2)]))
    expect(screen.getByText("New reply in “Thread 2”")).toBeTruthy()
    tick(AUTO_DISMISS_MS)
    expect(screen.queryByText("New reply in “Thread 2”")).toBeNull()
  })

  it("floats nothing for arrivals seen while the rail was open", () => {
    const view = render(rail([], false))
    tick(SETTLE_MS)
    view.rerender(rail([reply(3)], false))
    view.rerender(rail([reply(3)], true))
    expect(screen.queryByText("New reply in “Thread 3”")).toBeNull()
  })

  it("can be dismissed by hand", () => {
    const view = render(rail([]))
    tick(SETTLE_MS)
    view.rerender(rail([reply(4)]))
    fireEvent.click(screen.getByRole("button", { name: "Dismiss notification" }))
    expect(screen.queryByText("New reply in “Thread 4”")).toBeNull()
  })
})

describe("approvals from another agent's session", () => {
  const approval = {
    id: "pa_9", principal: "u1", tool_name: "gmail__GMAIL_SEND_EMAIL", arguments: {}, risk_tier: "irreversible",
    requested_at: new Date().toISOString(), status: "pending", resolved_at: null, resolved_by: null, _agent_type: "leads_qualifier",
  }
  const item = { id: "approval:pa_9", kind: "approval", agentType: "leads_qualifier", approval } as unknown as Notification
  const other = (collapsed: boolean, items: Notification[], resolve: (a: unknown, d: string) => Promise<void>) => (
    <AgentRail
      workspaceId={null} agentTarget="autonomous" notifications={[]} feed={{ leads_qualifier: items }} collapsed={collapsed}
      approvalsError={false} onRetryApprovals={() => {}} onOpenThread={() => {}} deployments={[]}
      onResolveApproval={resolve as never}
    />
  )

  it("can be approved from the floating card", async () => {
    const resolve = vi.fn(async () => {})
    const view = render(other(true, [], resolve))
    tick(SETTLE_MS)
    view.rerender(other(true, [item], resolve))
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Approve" })) })
    expect(resolve).toHaveBeenCalledWith(approval, "approve")
  })

  it("is listed once in the open rail, with its decision buttons", async () => {
    const resolve = vi.fn(async () => {})
    render(other(false, [item], resolve))
    expect(screen.getAllByRole("button", { name: "Approve" })).toHaveLength(1)
    expect(screen.queryByText("Waiting on you elsewhere")).toBeNull()
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Deny" })) })
    expect(resolve).toHaveBeenCalledWith(approval, "deny")
  })
})
