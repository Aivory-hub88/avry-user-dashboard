"use client"

/**
 * The side panel of Console in the iOS app: slides in from the left. Quick access to the screens the
 * dock has no room for, then the conversations grouped Today / Yesterday / Earlier with the agent's
 * avatar on each, and the account (which opens Settings) at the bottom. Search sits behind the
 * button in the header, as in the Gemini app.
 */
import Link from "next/link"
import { useMemo, useRef, useState } from "react"
import { AgentAvatar } from "@/components/office/AgentAvatar"
import { Initials, ago, useAccount } from "@/components/app/iosUi"
import { useSay } from "@/hooks/useSay"
import type { Say } from "@/lib/say"
import type { ChatSession } from "@/hooks/useChat"
import { useTaskBoard } from "@/hooks/useTaskBoard"
import { splitTasks } from "@/lib/iosTasks"
import { isRoomThread } from "@/lib/agentThreads"
import { PREBUILT_AGENTS } from "@/lib/agentChat"
import { asset } from "@/lib/asset"

type Group = "Today" | "Yesterday" | "Earlier"
const GROUPS: Group[] = ["Today", "Yesterday", "Earlier"]

function groupOf(ts: number): Group {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  if (ts >= d.getTime()) return "Today"
  if (ts >= d.getTime() - 86_400_000) return "Yesterday"
  return "Earlier"
}

const stroke = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" } as const

const shortcuts = (say: Say) => [
  { href: "/tasks", label: say("Tasks", "Tugas"), path: "M9 6h11M9 12h11M9 18h11M3.500 6l1 1 2-2M3.500 12l1 1 2-2M3.500 18l1 1 2-2" },
  { href: "/agents", label: say("Agents", "Agen"), path: "M12 11a3.500 3.500 0 100-7 3.500 3.500 0 000 7zM5 20c0-3.500 3-5.500 7-5.500s7 2 7 5.500" },
  { href: "/integrations", label: say("Integrations", "Integrasi"), path: "M9 3v5M15 3v5M6.500 8h11v3a5.500 5.500 0 01-11 0zM12 16.500V21" },
  { href: "/overview", label: say("Overview", "Ringkasan"), path: "M5 20v-7M12 20V4M19 20v-11" },
]

function GroupGlyph() {
  return (
    <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#26343a] text-[#f3f5f5]">
      <svg width="16" height="16" viewBox="0 0 24 24">
        <circle fill="currentColor" cx="9" cy="8" r="3.500" />
        <circle fill="currentColor" fillOpacity=".55" cx="17" cy="9" r="2.800" />
        <path fill="currentColor" d="M2.500 19c0-3 2.800-5 6.500-5s6.500 2 6.500 5z" />
      </svg>
    </span>
  )
}

export default function IosHistoryPanel({
  open,
  sessions,
  currentSessionId,
  onClose,
  onNew,
  onOpen,
  onDelete,
}: {
  open: boolean
  sessions: ChatSession[]
  currentSessionId: string
  onClose: () => void
  onNew: () => void
  onOpen: (id: string) => void
  onDelete: (id: string) => void
}) {
  const say = useSay()
  const groupLabel: Record<Group, string> = { Today: say("Today", "Hari ini"), Yesterday: say("Yesterday", "Kemarin"), Earlier: say("Earlier", "Sebelumnya") }
  const who = useAccount()
  const [query, setQuery] = useState("")
  const [confirming, setConfirming] = useState<string | null>(null)
  const [searching, setSearching] = useState(false)
  // Only polled while the panel is open.
  const { tasks } = useTaskBoard(open)
  const attention = splitTasks(tasks ?? []).attention.length

  // Who a conversation is with: an agent's type, "room" for the group chat, "console" for the regular chat.
  const [picked, setPicked] = useState<string | null>(null)
  const keyOf = (s: ChatSession) => (isRoomThread(s) ? "room" : s.agentType || "console")

  const withMessages = useMemo(() => sessions.filter((s) => s.messages.length > 0), [sessions])
  // One chip per kind of conversation that exists, most recently active first. Not shown for a single kind.
  const kinds = useMemo(() => {
    const seen = new Map<string, number>()
    for (const s of withMessages) {
      const k = keyOf(s)
      seen.set(k, Math.max(seen.get(k) ?? 0, s.updatedAt))
    }
    return [...seen.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k)
  }, [withMessages])
  const filter = picked && kinds.includes(picked) ? picked : null

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    return withMessages
      .filter((s) => (!filter || keyOf(s) === filter) && (!q || (s.title || "").toLowerCase().includes(q)))
      .sort((a, b) => b.updatedAt - a.updatedAt)
  }, [withMessages, query, filter])

  const close = () => {
    setConfirming(null)
    onClose()
  }

  // Swipe left on the panel to close it.
  const swipe = useRef<{ x: number; y: number } | null>(null)
  const swipeStart = (e: React.TouchEvent) => {
    swipe.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }
  }
  const swipeMove = (e: React.TouchEvent) => {
    const s = swipe.current
    if (!s) return
    const dx = e.touches[0].clientX - s.x
    const dy = Math.abs(e.touches[0].clientY - s.y)
    if (dx < -56 && -dx > dy * 1.5) {
      swipe.current = null
      close()
    }
  }

  return (
    <div className="ios-panel" data-open={open || undefined} aria-hidden={!open}>
      <div className="ios-panel__scrim" onClick={close} />
      <aside className="ios-panel__sheet" data-no-swipe="" aria-label={say("Side panel", "Panel samping")} onTouchStart={swipeStart} onTouchMove={swipeMove}>
        <div className="flex items-center justify-between gap-3 px-5 pb-1 pt-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={asset("/Aivory_logo_2026.svg?v=20261104")} alt="Aivory" className="h-[13px] w-auto" />
          <div className="flex rounded-full border border-[rgb(214_234_240/0.09)] bg-[#141b1e] text-[#f3f5f5]">
            <button
              type="button"
              aria-label={say("Search conversations", "Cari percakapan")}
              aria-pressed={searching}
              onClick={() => {
                setSearching((v) => !v)
                setQuery("")
              }}
              className="flex h-11 w-11 items-center justify-center rounded-full active:scale-[0.95]"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" {...stroke}>
                <circle cx="11" cy="11" r="6.500" />
                <path d="M16 16l4.500 4.500" />
              </svg>
            </button>
            <button type="button" aria-label={say("Close panel", "Tutup panel")} onClick={close} className="flex h-11 w-11 items-center justify-center rounded-full active:scale-[0.95]">
              <svg width="18" height="18" viewBox="0 0 24 24" {...stroke}>
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>
        </div>
        {searching && (
          <div className="px-4 py-1">
          <input
            type="search"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={say("Search conversations", "Cari percakapan")}
            aria-label={say("Search conversations", "Cari percakapan")}
            className="h-11 w-full rounded-[14px] border border-[rgb(214_234_240/0.09)] bg-[#141b1e] px-3.5 text-[16px] text-[#f3f5f5] outline-none placeholder:text-[#9aabb1]"
          />
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
          {!searching && (
            <nav aria-label={say("Quick access", "Akses cepat")} className="pb-2 pt-1">
              {shortcuts(say).map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={close}
                  className="flex min-h-12 items-center gap-3 rounded-[14px] px-3 text-[15px] text-[#f3f5f5] active:opacity-70"
                  style={{ textDecoration: "none" }}
                >
                  <span aria-hidden="true" className="flex w-8 justify-center">
                    <svg width="21" height="21" viewBox="0 0 24 24" {...stroke} strokeWidth={1.7}>
                      <path d={item.path} />
                    </svg>
                  </span>
                  <span className="flex-1">{item.label}</span>
                  {item.href === "/tasks" && attention > 0 && (
                    <span aria-label={say(`${attention} need attention`, `${attention} perlu dicek`)} className="min-w-6 rounded-full bg-[rgb(196_86_42/0.25)] px-2 py-0.5 text-center text-xs font-bold text-[#eea079]">
                      {attention}
                    </span>
                  )}
                </Link>
              ))}
            </nav>
          )}
          <button
            type="button"
            onClick={() => {
              onNew()
              close()
            }}
            className="flex h-11 items-center gap-2.5 rounded-[14px] w-full px-3 text-[15px] font-medium text-[#f3f5f5] active:scale-[0.98]"
          >
            <span aria-hidden="true" className="flex h-8 w-8 items-center justify-center rounded-full border border-[rgb(214_234_240/0.09)] bg-[rgb(214_234_240/0.05)] text-[rgb(235_243_245/0.74)]">
              <svg width="18" height="18" viewBox="0 0 24 24" {...stroke} strokeWidth={2.4}>
                <path d="M12 5.500v13M5.500 12h13" />
              </svg>
            </span>
            {say("New conversation", "Percakapan baru")}
          </button>
          {kinds.length > 1 && (
            <div role="group" aria-label={say("Filter by agent", "Saring menurut agen")} className="-mx-2 flex gap-2.5 overflow-x-auto px-3 py-1">
              {kinds.map((k) => {
                const on = filter === k
                return (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={on}
                    aria-label={k === "room" ? say("Group chats", "Obrolan grup") : k === "console" ? "Console" : `${PREBUILT_AGENTS.find((x) => x.type === k)?.name ?? k}`}
                    onClick={() => setPicked(on ? null : k)}
                    className="shrink-0 rounded-full p-[3px] active:scale-[0.95]"
                    style={{ boxShadow: on ? "0 0 0 2px #f3f5f5" : "none", opacity: filter && !on ? 0.45 : 1 }}
                  >
                    {k === "room" ? <GroupGlyph /> : <AgentAvatar type={k === "console" ? null : k} size={32} />}
                  </button>
                )
              })}
            </div>
          )}
          {rows.length === 0 ? (
            <p className="px-3 pt-8 text-center text-sm text-[#9aabb1]">{query || filter ? say("No conversations match.", "Tidak ada percakapan yang cocok.") : say("No conversations yet.", "Belum ada percakapan.")}</p>
          ) : (
            GROUPS.map((g) => {
              const list = rows.filter((s) => groupOf(s.updatedAt) === g)
              if (list.length === 0) return null
              return (
                <section key={g} aria-label={groupLabel[g]}>
                  <h2 className="px-3 pb-1 pt-3 text-xs font-medium text-[#9aabb1]">{groupLabel[g]}</h2>
                  {list.map((s) =>
                    confirming === s.id ? (
                      <div key={s.id} className="flex min-h-[56px] items-center gap-2 rounded-[14px] bg-[#141b1e] px-3 text-sm text-[#f3f5f5]">
                        <span className="min-w-0 flex-1 truncate">{say("Delete this conversation?", "Hapus percakapan ini?")}</span>
                        <button type="button" onClick={() => setConfirming(null)} className="h-9 rounded-full px-3 text-[13px] font-semibold text-[#9aabb1]">
                          {say("Cancel", "Batal")}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setConfirming(null)
                            onDelete(s.id)
                          }}
                          className="h-9 rounded-full bg-[rgb(196_86_42/0.2)] px-3 text-[13px] font-semibold text-[#eea079]"
                        >
                          {say("Delete", "Hapus")}
                        </button>
                      </div>
                    ) : (
                      <div
                        key={s.id}
                        className={`flex min-h-[56px] items-center rounded-[14px] ${s.id === currentSessionId ? "bg-[#141b1e]" : ""}`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onOpen(s.id)
                            close()
                          }}
                          aria-current={s.id === currentSessionId ? "true" : undefined}
                          className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2 text-left"
                        >
                          {isRoomThread(s) ? <GroupGlyph /> : <AgentAvatar type={s.agentType} size={32} />}
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[14px] font-medium text-[#f3f5f5]">{s.title || say("New conversation", "Percakapan baru")}</span>
                            <span className="block truncate text-xs text-[#9aabb1]">{ago(new Date(s.updatedAt).toISOString(), say)}</span>
                          </span>
                        </button>
                        <button
                          type="button"
                          aria-label={say(`Delete ${s.title || "conversation"}`, `Hapus ${s.title || "percakapan"}`)}
                          onClick={() => setConfirming(s.id)}
                          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#9aabb1] active:scale-[0.95]"
                        >
                          <svg width="18" height="18" viewBox="0 0 24 24" {...stroke}>
                            <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12M9 7V4h6v3" />
                          </svg>
                        </button>
                      </div>
                    ),
                  )}
                </section>
              )
            })
          )}
        </div>

        <Link
          href="/settings"
          onClick={close}
          className="flex min-h-[64px] items-center gap-3 border-t border-[rgb(214_234_240/0.09)] px-5 text-[#f3f5f5]"
          style={{ textDecoration: "none", paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
        >
          <Initials name={who.name} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">{who.name}</span>
            <span className="block text-xs text-[#9aabb1]">{say("Settings", "Pengaturan")}</span>
          </span>
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" className="text-[#9aabb1]" {...stroke}>
            <circle cx="12" cy="12" r="3" />
            <path d="M19.400 15a1.700 1.700 0 00.3 1.800l.1.100a2 2 0 11-2.800 2.800l-.1-.1a1.700 1.700 0 00-1.800-.3 1.700 1.700 0 00-1 1.500V21a2 2 0 11-4 0v-.1a1.700 1.700 0 00-1.100-1.500 1.700 1.700 0 00-1.800.3l-.1.100a2 2 0 11-2.800-2.800l.1-.1a1.700 1.700 0 00.3-1.800 1.700 1.700 0 00-1.500-1H3a2 2 0 110-4h.1a1.700 1.700 0 001.500-1.100 1.700 1.700 0 00-.3-1.800l-.1-.1a2 2 0 112.800-2.800l.1.100a1.700 1.700 0 001.800.3H9a1.700 1.700 0 001-1.500V3a2 2 0 114 0v.1a1.700 1.700 0 001 1.500 1.700 1.700 0 001.800-.3l.1-.1a2 2 0 112.800 2.800l-.1.100a1.700 1.700 0 00-.3 1.800V9a1.700 1.700 0 001.500 1H21a2 2 0 110 4h-.1a1.700 1.700 0 00-1.500 1z" />
          </svg>
        </Link>
      </aside>
    </div>
  )
}
