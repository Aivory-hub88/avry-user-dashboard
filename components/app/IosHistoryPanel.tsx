"use client"

/**
 * Conversation history for Console in the iOS app: a flat panel that slides in from the left.
 * New conversation and search on top, the conversations grouped Today / Yesterday / Earlier with the
 * agent's avatar on each, and the account (which opens Settings) at the bottom. Only Console has
 * it; the other tabs keep their own lists. The design has the clock button that opens it but not
 * the panel itself, so the content follows the Claude app's: history first, nothing else.
 */
import Link from "next/link"
import { useMemo, useRef, useState } from "react"
import { AgentAvatar } from "@/components/office/AgentAvatar"
import { Initials, ago, useAccount } from "@/components/app/iosUi"
import type { ChatSession } from "@/hooks/useChat"
import { isRoomThread } from "@/lib/agentThreads"
import { PREBUILT_AGENTS } from "@/lib/agentChat"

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
  const who = useAccount()
  const [query, setQuery] = useState("")
  const [confirming, setConfirming] = useState<string | null>(null)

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
      <aside className="ios-panel__sheet" data-no-swipe="" aria-label="Conversation history" onTouchStart={swipeStart} onTouchMove={swipeMove}>
        <div className="flex flex-col gap-2 px-4 pb-2 pt-3">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search conversations"
            aria-label="Search conversations"
            className="h-11 w-full rounded-[14px] border border-[rgb(214_234_240/0.09)] bg-[#141b1e] px-3.5 text-[16px] text-[#f3f5f5] outline-none placeholder:text-[#9aabb1]"
          />
          {kinds.length > 1 && (
            <div role="group" aria-label="Filter by agent" className="-mx-4 flex gap-2.5 overflow-x-auto px-4 py-1">
              {kinds.map((k) => {
                const on = filter === k
                return (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={on}
                    aria-label={k === "room" ? "Group chats" : k === "console" ? "Console" : `${PREBUILT_AGENTS.find((x) => x.type === k)?.name ?? k}`}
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
          <button
            type="button"
            onClick={() => {
              onNew()
              close()
            }}
            className="flex h-11 items-center gap-2.5 rounded-[14px] px-1.5 text-[15px] font-medium text-[#f3f5f5] active:scale-[0.98]"
          >
            <span aria-hidden="true" className="flex h-8 w-8 items-center justify-center rounded-full border border-[rgb(214_234_240/0.09)] bg-[rgb(214_234_240/0.05)] text-[rgb(235_243_245/0.74)]">
              <svg width="18" height="18" viewBox="0 0 24 24" {...stroke} strokeWidth={2.4}>
                <path d="M12 5.500v13M5.500 12h13" />
              </svg>
            </span>
            New conversation
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
          {rows.length === 0 ? (
            <p className="px-3 pt-8 text-center text-sm text-[#9aabb1]">{query || filter ? "No conversations match." : "No conversations yet."}</p>
          ) : (
            GROUPS.map((g) => {
              const list = rows.filter((s) => groupOf(s.updatedAt) === g)
              if (list.length === 0) return null
              return (
                <section key={g} aria-label={g}>
                  <h2 className="px-3 pb-1 pt-3 text-xs font-medium text-[#9aabb1]">{g}</h2>
                  {list.map((s) =>
                    confirming === s.id ? (
                      <div key={s.id} className="flex min-h-[56px] items-center gap-2 rounded-[14px] bg-[#141b1e] px-3 text-sm text-[#f3f5f5]">
                        <span className="min-w-0 flex-1 truncate">Delete this conversation?</span>
                        <button type="button" onClick={() => setConfirming(null)} className="h-9 rounded-full px-3 text-[13px] font-semibold text-[#9aabb1]">
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setConfirming(null)
                            onDelete(s.id)
                          }}
                          className="h-9 rounded-full bg-[rgb(196_86_42/0.2)] px-3 text-[13px] font-semibold text-[#eea079]"
                        >
                          Delete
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
                            <span className="block truncate text-[14px] font-medium text-[#f3f5f5]">{s.title || "New conversation"}</span>
                            <span className="block truncate text-xs text-[#9aabb1]">{ago(new Date(s.updatedAt).toISOString())}</span>
                          </span>
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${s.title || "conversation"}`}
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
            <span className="block text-xs text-[#9aabb1]">Settings</span>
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
