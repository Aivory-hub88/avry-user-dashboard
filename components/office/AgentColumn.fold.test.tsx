/**
 * @vitest-environment jsdom
 * The collapsed agent column can fold its avatar list into a short stack.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest"
import { render, screen, fireEvent, cleanup } from "@testing-library/react"

vi.mock("next/image", () => ({ default: () => null }))
vi.mock("next/link", () => ({ default: ({ children }: { children: React.ReactNode }) => <a>{children}</a> }))
vi.mock("next-intl", () => ({ useTranslations: () => (k: string) => k, useLocale: () => "en" }))

import AgentColumn from "./AgentColumn"

const column = () => (
  <AgentColumn
    {...({
      collapsed: true, agentTarget: "leads_qualifier", inRoom: false, missionControlActive: false,
      sessionsByAgent: {}, notificationsByAgent: { finance_invoice_ops: [{ id: "1" }, { id: "2" }] },
      deployments: [], streamingAgentType: null, activeRunsByAgentType: {},
      onOpenAgent: () => {}, onOpenMissionControl: () => {}, onSelectAgent: () => {}, onToggleCollapse: () => {},
    } as unknown as React.ComponentProps<typeof AgentColumn>)}
  />
)

beforeEach(() => {
  const store = new Map<string, string>()
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  })
})
afterEach(cleanup)

describe("agent column fold", () => {
  it("folds to the open agent and a stack that carries the hidden count, then opens again", () => {
    const view = render(column())
    const all = view.container.querySelectorAll("button[title]").length
    fireEvent.click(screen.getByRole("button", { name: "Fold agent list" }))
    expect(view.container.querySelectorAll("button[title]").length).toBeLessThan(all)
    const more = screen.getByRole("button", { name: /Show \d+ more agents/ })
    expect(more.textContent).toContain("2")
    fireEvent.click(more)
    expect(view.container.querySelectorAll("button[title]").length).toBe(all)
  })

  it("remembers the fold", () => {
    render(column())
    fireEvent.click(screen.getByRole("button", { name: "Fold agent list" }))
    cleanup()
    render(column())
    expect(screen.getByRole("button", { name: /Show \d+ more agents/ })).toBeTruthy()
  })
})
