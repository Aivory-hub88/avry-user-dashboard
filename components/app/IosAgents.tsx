"use client"

/**
 * Agents in the iOS app: the website's grid of tall marketing cards as one flat list that fits a
 * phone. Each agent is a row (avatar, name, role, what it does) with where it is connected and a
 * Configure button; Disconnect asks for a second tap because window.confirm does not work in the app.
 * The data and handlers stay in app/agents/page.tsx; this only draws them.
 */
import Link from "next/link"
import { useState } from "react"
import { AgentAvatar } from "@/components/office/AgentAvatar"
import { card } from "@/components/app/iosUi"
import type { AgentDeployment } from "@/lib/agentChat"

const quiet = "rgb(214 234 240 / 0.09)"
const control = "inline-flex min-h-9 items-center rounded-[10px] bg-[rgb(214_234_240/0.08)] px-3 text-[13px] text-[#f3f5f5] active:opacity-70"

export interface IosAgentRow {
  agentType: string
  name: string
  title: string
  description: string
  /** Plan needed to use it ("Business", "Enterprise"), or null when open to everyone. */
  plan: string | null
}

export interface IosAgentsProps {
  title: string
  rows: IosAgentRow[]
  deployments: AgentDeployment[]
  /** "Credits: unlimited" / "Credits: 240", or null while unknown. */
  credits: string | null
  labels: { configure: string; disconnect: string; consoleDeployment: string; teams: string; settings: string; tapAgain: string; channel: Record<string, string> }
  onConfigure: (row: IosAgentRow) => void
  onDisconnect: (d: AgentDeployment) => Promise<void> | void
}

export default function IosAgents(p: IosAgentsProps) {
  const [confirming, setConfirming] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  return (
    <div data-ios-screen className="mx-auto flex min-h-0 w-full max-w-[640px] flex-1 flex-col">
      <header className="px-5 pb-1.5" style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 6px)" }}>
        <Link href="/settings" className="inline-flex min-h-11 items-center gap-1 text-sm text-[#9aabb1]" style={{ textDecoration: "none" }}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" />
          </svg>
          {p.labels.settings}
        </Link>
        <h1 className="m-0 text-[24px] font-light tracking-[-0.02em] text-[#f3f5f5]">{p.title}</h1>
        {p.credits && <p className="m-0 mt-0.5 text-xs text-[#9aabb1]">{p.credits}</p>}
      </header>

      <main className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-auto px-4 pb-28 pt-2">
        <div className={`${card} px-4`}>
          {p.rows.map((row) => {
            const mine = p.deployments.filter((d) => d.agentType === row.agentType)
            return (
              <div key={row.agentType} className="border-b py-3.5 last:border-b-0" style={{ borderColor: quiet }}>
                <div className="flex items-center gap-3">
                  <AgentAvatar type={row.agentType} size={44} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[16px] text-[#f3f5f5]">{row.name}</div>
                    <div className="truncate text-xs text-[#9aabb1]">{row.title}</div>
                  </div>
                  {row.plan && <span className="shrink-0 text-xs text-[#9aabb1]">{row.plan}</span>}
                </div>
                {row.description && <p className="m-0 mt-2 line-clamp-3 pl-[56px] text-[13px] leading-snug text-[#9aabb1]">{row.description}</p>}

                <div className="mt-2.5 flex flex-col gap-1 pl-[56px]">
                  <div className="text-[13px] text-[#f3f5f5]/80">{p.labels.consoleDeployment}</div>
                  {mine.map((d) => {
                    const key = `${d.kind}_${d.id}`
                    return (
                      <div key={key} className="flex min-h-9 items-center justify-between gap-3">
                        <span className="min-w-0 truncate text-[13px] text-[#f3f5f5]/80">
                          {p.labels.channel[d.kind] ?? d.kind} · {d.label}
                        </span>
                        <button
                          type="button"
                          disabled={busy === key}
                          className={`${control} shrink-0 disabled:opacity-50`}
                          onClick={async () => {
                            if (confirming !== key) return setConfirming(key)
                            setConfirming(null)
                            setBusy(key)
                            try {
                              await p.onDisconnect(d)
                            } finally {
                              setBusy(null)
                            }
                          }}
                        >
                          {confirming === key ? p.labels.tapAgain : p.labels.disconnect}
                        </button>
                      </div>
                    )
                  })}
                </div>

                <div className="mt-3 pl-[56px]">
                  <button type="button" className={`${control} font-medium`} onClick={() => p.onConfigure(row)}>
                    {p.labels.configure}
                  </button>
                </div>
              </div>
            )
          })}
        </div>

        <Link href="/agents/teams" className={`${card} flex min-h-[52px] items-center justify-between px-4 text-sm text-[#f3f5f5]`} style={{ textDecoration: "none" }}>
          {p.labels.teams}
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#9aabb1" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M9 5l7 7-7 7" />
          </svg>
        </Link>
      </main>
    </div>
  )
}
