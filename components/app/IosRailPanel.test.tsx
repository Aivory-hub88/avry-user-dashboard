/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, afterEach } from "vitest"
import { render as mount, screen, fireEvent, cleanup } from "@testing-library/react"
import { NextIntlClientProvider } from "next-intl"
import type { ReactElement, ReactNode } from "react"

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock("@/components/office/AgentAvatar", () => ({ AgentAvatar: () => null }))
vi.mock("@/lib/authManager", () => ({ AuthManager: { getUser: () => null } }))

import IosConsoleHeader from "./IosConsoleHeader"
import IosRailPanel from "./IosRailPanel"

afterEach(cleanup)

const wrapper = (locale: string) =>
  function Language({ children }: { children: ReactNode }) {
    return <NextIntlClientProvider locale={locale} messages={{}}>{children}</NextIntlClientProvider>
  }
const render = (ui: ReactElement, locale = "en") => mount(ui, { wrapper: wrapper(locale) })

const header = (onPanel?: () => void, locale?: string) =>
  render(<IosConsoleHeader onNew={vi.fn()} onHistory={vi.fn()} onPickAgent={vi.fn()} onPanel={onPanel} agentType={null} agentName="Console" />, locale)

describe("Console side panel on iOS", () => {
  it("the header has a side panel button that opens it", () => {
    const onPanel = vi.fn()
    header(onPanel)
    fireEvent.click(screen.getByRole("button", { name: "Open side panel" }))
    expect(onPanel).toHaveBeenCalledTimes(1)
  })

  it("speaks Indonesian when that language is chosen", () => {
    header(vi.fn(), "id")
    expect(screen.getByRole("button", { name: "Buka panel samping" })).toBeTruthy()
  })

  it("no button when the screen has no panel to open", () => {
    header()
    expect(screen.queryByRole("button", { name: "Open side panel" })).toBeNull()
  })

  it("mounts its content only while open, and the scrim closes it", () => {
    const onClose = vi.fn()
    const { rerender, container } = render(
      <IosRailPanel open={false} onClose={onClose}>
        <span>rail content</span>
      </IosRailPanel>,
    )
    expect(screen.queryByText("rail content")).toBeNull()
    rerender(
      <IosRailPanel open onClose={onClose}>
        <span>rail content</span>
      </IosRailPanel>,
    )
    expect(screen.getByText("rail content")).toBeTruthy()
    fireEvent.click(container.querySelector(".ios-panel__scrim")!)
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
