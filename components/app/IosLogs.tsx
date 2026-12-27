"use client"

/**
 * Execution Logs in the iOS app: the website's four-column table as one row per run or approval,
 * newest first, with the same All / Runs / Approvals filter. Data and loading stay in app/logs/page.tsx.
 * The website's empty state links to Workflows, which is a Mac and web page, so it is plain text here.
 */
import Link from "next/link"
import { useSay } from "@/hooks/useSay"
import { card } from "@/components/app/iosUi"
import { formatDuration, formatWhen, type ActivityItem } from "@/lib/activity"

const quiet = "rgb(214 234 240 / 0.09)"
const control = "inline-flex min-h-9 items-center rounded-[10px] bg-[rgb(214_234_240/0.08)] px-3 text-[13px] text-[#f3f5f5] active:opacity-70 disabled:opacity-50"

export type LogFilter = "all" | ActivityItem["kind"]

export interface IosLogsProps {
  title: string
  locale: string
  loading: boolean
  failed: boolean
  /** There is a list from an earlier load to keep on screen. */
  stale: boolean
  items: ActivityItem[]
  filter: LogFilter
  onFilter: (f: LogFilter) => void
  onRefresh: () => void
  notice: string | null
  t: {
    refresh: string
    loading: string
    loadError: string
    noLogs: string
    retention: string
    unknownWorkflow: string
    filters: Record<LogFilter, string>
    kind: Record<ActivityItem["kind"], string>
    state: (status: ActivityItem["status"]) => string
  }
}

const FILTERS: LogFilter[] = ["all", "run", "approval"]

export default function IosLogs(p: IosLogsProps) {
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
        <div className="flex items-center justify-between gap-3">
          <h1 className="m-0 text-[24px] font-light tracking-[-0.02em] text-[#f3f5f5]">{p.title}</h1>
          <button type="button" className={control} onClick={p.onRefresh} disabled={p.loading}>{p.t.refresh}</button>
        </div>
      </header>

      <main className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-auto px-4 pb-28 pt-2">
        <div role="group" className="ios-glass-seg flex gap-1 rounded-full border border-[rgb(214_234_240/0.09)] bg-black/30 p-[3px]">
          {FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={p.filter === f}
              onClick={() => p.onFilter(f)}
              className={`min-h-[38px] flex-1 rounded-full text-xs font-bold ${p.filter === f ? "bg-[#f3f5f5] text-[#141a1d]" : "text-[#9aabb1]"}`}
            >
              {p.t.filters[f]}
            </button>
          ))}
        </div>

        {p.failed && <p className="m-0 px-1 text-[13px] text-[#eea079]" role="alert">{p.stale ? say("Couldn’t refresh. Showing the last list.", "Gagal memuat ulang. Menampilkan daftar terakhir.") : p.t.loadError}</p>}
        {!p.failed && p.notice && <p className="m-0 px-1 text-[13px] text-[#9aabb1]">{p.notice}</p>}

        {p.loading ? (
          <p className="m-0 px-1 text-sm text-[#9aabb1]">{p.t.loading}</p>
        ) : p.failed && !p.stale ? null : p.items.length === 0 ? (
          <p className="m-0 px-1 text-sm text-[#9aabb1]">{p.t.noLogs}</p>
        ) : (
          <div className={`${card} px-4`}>
            {p.items.map((item) => (
              <div key={item.id} className="flex items-start justify-between gap-3 border-b py-3 last:border-b-0" style={{ borderColor: quiet }}>
                <div className="min-w-0">
                  <div className="truncate text-[15px] text-[#f3f5f5]">{item.workflowTitle ?? p.t.unknownWorkflow}</div>
                  <div className="text-xs leading-snug text-[#9aabb1]">
                    {p.t.kind[item.kind]} #{item.reference} · {formatWhen(item.at, p.locale)}
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="text-[13px]" style={{ color: item.status === "failed" || item.status === "rejected" ? "#eea079" : "#f3f5f5" }}>{p.t.state(item.status)}</div>
                  <div className="text-xs text-[#9aabb1]">{formatDuration(item.durationMs)}</div>
                </div>
              </div>
            ))}
          </div>
        )}

        <p className="m-0 px-1 pt-1 text-xs text-[#9aabb1]">{p.t.retention}</p>
      </main>
    </div>
  )
}
