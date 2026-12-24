"use client"

/** What the agents are working on, in the iOS app: Running / Needs attention / Done, all agents together. */
import Link from "next/link"
import { useState } from "react"
import { AgentAvatar } from "@/components/office/AgentAvatar"
import { ago, card } from "@/components/app/iosUi"
import { useTaskBoard } from "@/hooks/useTaskBoard"
import { stopTaskOnServer } from "@/hooks/useStuckTasks"
import { splitTasks, type TaskTab } from "@/lib/iosTasks"
import { PREBUILT_AGENTS } from "@/lib/agentChat"
import { formatDuration } from "@/lib/activity"

const quiet = "rgb(214 234 240 / 0.09)"
const pill = "inline-flex h-9 shrink-0 items-center rounded-full px-3 text-[13px] font-semibold active:opacity-70 disabled:opacity-50"

const TABS: { id: TaskTab; label: string; empty: string }[] = [
  { id: "running", label: "Running", empty: "Nothing is running right now." },
  { id: "attention", label: "Needs attention", empty: "Nothing is stuck." },
  { id: "done", label: "Done", empty: "No tasks finished in the last 14 days." },
]

export default function IosTasks() {
  const { tasks, failed, reload } = useTaskBoard(true)
  const [tab, setTab] = useState<TaskTab>("running")
  const [confirming, setConfirming] = useState<string | null>(null)
  const [stopping, setStopping] = useState<string | null>(null)
  const [stopError, setStopError] = useState<string | null>(null)

  const tabs = splitTasks(tasks ?? [])
  const rows = tabs[tab]

  const stop = async (id: string) => {
    setConfirming(null)
    setStopError(null)
    setStopping(id)
    try {
      await stopTaskOnServer(id)
      await reload()
    } catch (e) {
      setStopError(e instanceof Error ? e.message : "Stop failed")
    } finally {
      setStopping(null)
    }
  }

  return (
    <div data-ios-screen className="mx-auto flex min-h-0 w-full max-w-[640px] flex-1 flex-col">
      <header className="px-5 pb-1.5" style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 6px)" }}>
        <Link href="/console" className="inline-flex min-h-11 items-center gap-1 text-sm text-[#9aabb1]" style={{ textDecoration: "none" }}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" />
          </svg>
          Console
        </Link>
        <h1 className="m-0 text-[24px] font-light tracking-[-0.02em] text-[#f3f5f5]">Tasks</h1>
      </header>

      <main className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-auto px-4 pb-28 pt-2">
        <div role="group" aria-label="Task state" className="ios-glass-seg flex gap-1 rounded-full border border-[rgb(214_234_240/0.09)] bg-black/30 p-[3px]">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-pressed={tab === t.id}
              onClick={() => setTab(t.id)}
              className="min-h-[38px] flex-1 rounded-full text-xs font-bold text-[#9aabb1]"
            >
              {t.label}
              {tasks && t.id !== "done" && tabs[t.id].length > 0 ? ` ${tabs[t.id].length}` : ""}
            </button>
          ))}
        </div>

        {failed && (
          <p role="alert" className="m-0 px-1 text-[13px] text-[#eea079]">
            {tasks ? "Couldn't refresh. Showing the last list." : "Couldn't load your tasks. Trying again."}
          </p>
        )}
        {stopError && <p role="alert" className="m-0 px-1 text-[13px] text-[#eea079]">{stopError}</p>}

        {!tasks ? (
          failed ? null : <p className="m-0 px-1 text-sm text-[#9aabb1]">Loading…</p>
        ) : rows.length === 0 ? (
          <p className="m-0 px-1 text-sm text-[#9aabb1]">{TABS.find((t) => t.id === tab)?.empty}</p>
        ) : (
          <div className={`${card} px-4`}>
            {rows.map((t) => {
              const agent = PREBUILT_AGENTS.find((a) => a.type === t.agent_type)?.name ?? t.agent_type
              const state =
                t.status === "done"
                  ? `Done ${ago(t.updated_at)}`
                  : t.status === "blocked"
                    ? "Blocked"
                    : t.overdue
                      ? "Overdue"
                      : t.status === "todo"
                        ? "Queued"
                        : "Running"
              const note = t.status === "done" ? t.result_summary : t.blocked_reason
              return (
                <div key={t.task_id} className="flex items-start gap-3 border-b py-3 last:border-b-0" style={{ borderColor: quiet }}>
                  <AgentAvatar type={t.agent_type} size={32} />
                  <div className="min-w-0 flex-1">
                    <div className="line-clamp-2 text-[15px] text-[#f3f5f5]">{t.title || "Untitled task"}</div>
                    <div className="text-xs text-[#9aabb1]">
                      {agent} · <span style={{ color: tab === "attention" ? "#eea079" : undefined }}>{state}</span> · {formatDuration(t.elapsed_ms)}
                    </div>
                    {note && <div className="mt-1 line-clamp-3 text-xs text-[#9aabb1]">{note}</div>}
                  </div>
                  {t.status !== "done" &&
                    (confirming === t.task_id ? (
                      <div className="flex gap-1">
                        <button type="button" onClick={() => setConfirming(null)} className={`${pill} text-[#9aabb1]`}>Keep</button>
                        <button type="button" onClick={() => void stop(t.task_id)} className={`${pill} bg-[rgb(196_86_42/0.2)] text-[#eea079]`}>Stop</button>
                      </div>
                    ) : (
                      <button type="button" disabled={stopping === t.task_id} onClick={() => setConfirming(t.task_id)} className={`${pill} bg-[rgb(214_234_240/0.08)] text-[#f3f5f5]`}>
                        {stopping === t.task_id ? "Stopping…" : "Stop"}
                      </button>
                    ))}
                </div>
              )
            })}
          </div>
        )}
      </main>
    </div>
  )
}
