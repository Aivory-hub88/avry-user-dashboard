"use client"

/**
 * Overview in the iOS app: where the business stands (diagnostic, blueprint, workflows) and what
 * happened lately, as three flat rows and a list. Diagnostics, Blueprint and Workflows are pages of
 * the Mac app and the website only, so nothing here links to them; the one action is Open Console.
 * The data stays loaded by app/overview/page.tsx.
 */
import Link from "next/link"
import { useSay } from "@/hooks/useSay"
import { card } from "@/components/app/iosUi"
import type { DashboardData } from "@/types/dashboard"

const quiet = "rgb(214 234 240 / 0.09)"
const control = "inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-[rgb(214_234_240/0.08)] px-4 text-[15px] text-[#f3f5f5] active:opacity-70"

export interface IosOverviewProps {
  title: string
  state: "loading" | "error" | "ready"
  data: DashboardData | null
  onRetry: () => void
  s: {
    diagnostic: string
    blueprint: string
    workflows: string
    recent: string
    noActivity: string
    openConsole: string
    loading: string
    loadError: string
    retry: string
    /** Already translated status of the diagnostic ("Completed · Score 53/100"). */
    diagnosticLine: string
    blueprintLine: string
    workflowsLine: string
  }
}

function Label({ children }: { children: React.ReactNode }) {
  return <div className="px-1 pt-2 text-xs text-[#9aabb1]">{children}</div>
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-h-[52px] items-center justify-between gap-4 border-b py-2.5 last:border-b-0" style={{ borderColor: quiet }}>
      <span className="text-sm text-[#f3f5f5]">{label}</span>
      <span className="min-w-0 truncate text-right text-sm text-[#9aabb1]">{value}</span>
    </div>
  )
}

export default function IosOverview({ title, state, data, onRetry, s }: IosOverviewProps) {
  const say = useSay()
  return (
    <div data-ios-screen className="mx-auto flex min-h-0 w-full max-w-[640px] flex-1 flex-col">
      <header className="px-5 pb-1.5" style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 6px)" }}>
        <Link href="/settings" className="inline-flex min-h-11 items-center gap-1 text-sm text-[#9aabb1]" style={{ textDecoration: "none" }}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" />
          </svg>
          {say("Settings", "Pengaturan")}
        </Link>
        <h1 className="m-0 text-[24px] font-light tracking-[-0.02em] text-[#f3f5f5]">{title}</h1>
      </header>

      <main className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-auto px-4 pb-28 pt-2">
        {state === "loading" && <p className="m-0 px-1 text-sm text-[#9aabb1]">{s.loading}</p>}
        {state === "error" && (
          <div className="flex flex-col gap-3 px-1">
            <p className="m-0 text-sm text-[#eea079]">{s.loadError}</p>
            <button type="button" className={control} onClick={onRetry}>{s.retry}</button>
          </div>
        )}
        {state === "ready" && data && (
          <>
            <div className={`${card} px-4`}>
              <Fact label={s.diagnostic} value={s.diagnosticLine} />
              <Fact label={s.blueprint} value={s.blueprintLine} />
              <Fact label={s.workflows} value={s.workflowsLine} />
            </div>

            <Link href="/console" className={control} style={{ textDecoration: "none" }}>
              {s.openConsole}
            </Link>

            <Label>{s.recent}</Label>
            {data.recentActivity.length === 0 ? (
              <p className="m-0 px-1 text-sm text-[#9aabb1]">{s.noActivity}</p>
            ) : (
              <div className={`${card} px-4`}>
                {data.recentActivity.slice(0, 8).map((e) => (
                  <div key={e.id} className="border-b py-3 last:border-b-0" style={{ borderColor: quiet }}>
                    <div className="text-sm leading-snug text-[#f3f5f5]">{e.message}</div>
                    <div className="mt-0.5 text-xs text-[#9aabb1]">{e.timestamp}</div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </main>
    </div>
  )
}
