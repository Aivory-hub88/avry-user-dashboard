"use client"

/** What the agents are working on, in the iOS app: Running / Needs attention / Done, all agents together. */
import Link from "next/link"
import { useState } from "react"
import { AgentAvatar } from "@/components/office/AgentAvatar"
import { ago, card } from "@/components/app/iosUi"
import { useSay } from "@/hooks/useSay"
import type { Say } from "@/lib/say"
import { useTaskBoard } from "@/hooks/useTaskBoard"
import { stopTaskOnServer } from "@/hooks/useStuckTasks"
import { splitTasks, type TaskTab } from "@/lib/iosTasks"
import { PREBUILT_AGENTS } from "@/lib/agentChat"
import { formatDuration } from "@/lib/activity"

const quiet = "rgb(214 234 240 / 0.09)"
const pill = "inline-flex h-9 shrink-0 items-center rounded-full px-3 text-[13px] font-semibold active:opacity-70 disabled:opacity-50"

const tabsFor = (say: Say): { id: TaskTab; label: string; empty: string }[] => [
  { id: "running", label: say("Running", "Berjalan"), empty: say("Nothing is running right now.", "Tidak ada yang sedang berjalan.") },
  { id: "attention", label: say("Needs attention", "Perlu dicek"), empty: say("Nothing is stuck.", "Tidak ada yang macet.") },
  { id: "done", label: say("Done", "Selesai"), empty: say("No tasks finished in the last 14 days.", "Tidak ada tugas yang selesai dalam 14 hari terakhir.") },
]

export default function IosTasks() {
  const say = useSay()
  const labels = tabsFor(say)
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
      setStopError(say(e instanceof Error ? e.message : "Stop failed", "Tugas gagal dihentikan. Coba lagi."))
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
        <h1 className="m-0 text-[24px] font-light tracking-[-0.02em] text-[#f3f5f5]">{say("Tasks", "Tugas")}</h1>
      </header>

      <main className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-auto px-4 pb-28 pt-2">
        <div role="group" aria-label={say("Task state", "Status tugas")} className="ios-glass-seg flex gap-1 rounded-full border border-[rgb(214_234_240/0.09)] bg-black/30 p-[3px]">
          {labels.map((t) => (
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
            {tasks ? say("Couldn’t refresh. Showing the last list.", "Gagal memuat ulang. Menampilkan daftar terakhir.") : say("Couldn’t load your tasks. Trying again.", "Tugas Anda gagal dimuat. Mencoba lagi.")}
          </p>
        )}
        {stopError && <p role="alert" className="m-0 px-1 text-[13px] text-[#eea079]">{stopError}</p>}

        {!tasks ? (
          failed ? null : <p className="m-0 px-1 text-sm text-[#9aabb1]">{say("Loading…", "Memuat…")}</p>
        ) : rows.length === 0 ? (
          <p className="m-0 px-1 text-sm text-[#9aabb1]">{labels.find((t) => t.id === tab)?.empty}</p>
        ) : (
          <div className={`${card} px-4`}>
            {rows.map((t) => {
              const agent = PREBUILT_AGENTS.find((a) => a.type === t.agent_type)?.name ?? t.agent_type
              const state =
                t.status === "done"
                  ? say(`Done ${ago(t.updated_at)}`, `Selesai ${ago(t.updated_at, say)}`)
                  : t.status === "blocked"
                    ? say("Blocked", "Terhambat")
                    : t.overdue
                      ? say("Overdue", "Terlambat")
                      : t.status === "todo"
                        ? say("Queued", "Antre")
                        : say("Running", "Berjalan")
              const note = t.status === "done" ? t.result_summary : t.blocked_reason
              return (
                <div key={t.task_id} className="flex items-start gap-3 border-b py-3 last:border-b-0" style={{ borderColor: quiet }}>
                  <AgentAvatar type={t.agent_type} size={32} />
                  <div className="min-w-0 flex-1">
                    <div className="line-clamp-2 text-[15px] text-[#f3f5f5]">{t.title || say("Untitled task", "Tugas tanpa judul")}</div>
                    <div className="text-xs text-[#9aabb1]">
                      {agent} · <span style={{ color: tab === "attention" ? "#eea079" : undefined }}>{state}</span> · {formatDuration(t.elapsed_ms)}
                    </div>
                    {note && <div className="mt-1 line-clamp-3 text-xs text-[#9aabb1]">{note}</div>}
                  </div>
                  {t.status !== "done" &&
                    (confirming === t.task_id ? (
                      <div className="flex gap-1">
                        <button type="button" onClick={() => setConfirming(null)} className={`${pill} text-[#9aabb1]`}>{say("Keep", "Biarkan")}</button>
                        <button type="button" onClick={() => void stop(t.task_id)} className={`${pill} bg-[rgb(196_86_42/0.2)] text-[#eea079]`}>{say("Stop", "Hentikan")}</button>
                      </div>
                    ) : (
                      <button type="button" disabled={stopping === t.task_id} onClick={() => setConfirming(t.task_id)} className={`${pill} bg-[rgb(214_234_240/0.08)] text-[#f3f5f5]`}>
                        {stopping === t.task_id ? say("Stopping…", "Menghentikan…") : say("Stop", "Hentikan")}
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
