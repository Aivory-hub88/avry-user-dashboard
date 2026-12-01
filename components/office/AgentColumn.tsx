"use client"
/**
 * Left column of the Console "working office" — every agent the user can
 * talk to, each expanding to its own threads. Supersedes the old
 * AgentSelector dropdown in ConsoleTopBar: one place to switch agents,
 * not two.
 */
import { pickDirectThread } from "@/lib/agentThreads"
import { useEffect, useRef, useState } from "react"
import Image from "next/image"
import { ChevronRight, ChevronLeft, Lock, Plus, Trash2, LayoutGrid, Search, ChevronDown, ChevronUp } from "lucide-react"
import { useAgentStackFold } from "@/hooks/useAgentStackFold"
import { asset } from "@/lib/asset"
import { isExternalDeployment, type AgentDeployment } from "@/lib/agentChat"
import type { ActiveAgentRun } from "@/lib/agentRuns"
import type { ChatSession } from "@/hooks/useChat"
import type { Notification } from "@/types/notifications"
import { ThinkingDots } from "@/components/ui/ThinkingDots"
import { AgentAvatar } from "@/components/office/AgentAvatar"
import { OFFICE_ROWS, CHANNEL_ICON, AGENT_GLOW_COLOR, hexToRgba, relativeTime, lastPreview, formatBadgeCount } from "@/lib/officeRows"

interface AgentColumnProps {
  sessionsByAgent: Record<string, ChatSession[]>
  /** Approvals + missed-reply activity, merged — see useNotificationFeed.
   *  A row's badge counts "anything this agent needs your attention for,"
   *  not just approvals. */
  notificationsByAgent: Record<string, Notification[]>
  notificationsLoaded: boolean
  deployments: AgentDeployment[]
  currentSessionId: string
  agentTarget: string | null
  streamingAgentType: string | null | undefined
  /** Turns in flight right now across every channel — see
   *  hooks/useActiveRuns.ts. Same "this tab's stream isn't the only place
   *  an agent can be busy" gap MissionControl's isRunningElsewhere fixes. */
  activeRunsByAgentType: Record<string, ActiveAgentRun>
  setAgentTarget: (agent: string | null) => void
  switchSession: (sessionId: string) => void
  handleNewChat: () => void
  /** The group Room's session: never a Direct thread, whichever row is clicked. */
  roomSessionId?: string | null
  deleteThread: (sessionId: string) => void
  /** Whether Mission Control (the cross-agent overview) is the active view. */
  missionControlActive?: boolean
  onOpenMissionControl?: () => void
  /** Called whenever an agent/thread is opened from this column — lets the
   *  parent drop out of Mission Control even if the target agent/session
   *  was already the background selection (switchSession alone no-ops in
   *  that case, since currentSessionId hasn't actually changed). */
  onExitMissionControl?: () => void
  /** Controlled by OfficeShell — it owns the grid track sizing, this
   *  component just renders itself accordingly. */
  collapsed?: boolean
  onToggleCollapse?: () => void
}

type Row = (typeof OFFICE_ROWS)[number]
const ROWS = OFFICE_ROWS

/** CSS custom property feeding the `.agent-glow-ring` keyframe (see
 *  globals.css) — undefined for Aivory Console, which has no card color. */
function glowStyle(type: string | null): React.CSSProperties | undefined {
  const color = type ? AGENT_GLOW_COLOR[type] : undefined
  return color ? ({ "--glow-color": hexToRgba(color, 0.5) } as React.CSSProperties) : undefined
}

export default function AgentColumn({
  sessionsByAgent,
  notificationsByAgent,
  notificationsLoaded,
  deployments,
  currentSessionId,
  agentTarget,
  streamingAgentType,
  activeRunsByAgentType,
  setAgentTarget,
  switchSession,
  handleNewChat,
  roomSessionId,
  deleteThread,
  missionControlActive = false,
  onOpenMissionControl,
  onExitMissionControl,
  collapsed = false,
  onToggleCollapse,
}: AgentColumnProps) {
  const stack = useAgentStackFold()
  const [expanded, setExpanded] = useState<string>(agentTarget ?? "null")
  const [query, setQuery] = useState("")
  const [arrived, setArrived] = useState<Set<string>>(new Set())
  const [, forceNow] = useState(0)
  const approvalsInitRef = useRef(false)
  const prevCountsRef = useRef<Record<string, number>>({})

  useEffect(() => {
    const id = setInterval(() => forceNow((n) => n + 1), 60000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    // Skip the pulse on the very first snapshot — that's existing work
    // surfacing, not something that just "arrived". Only count increases
    // after that baseline count as an arrival.
    if (!notificationsLoaded) return
    if (!approvalsInitRef.current) {
      approvalsInitRef.current = true
      for (const row of ROWS) prevCountsRef.current[row.key] = notificationsByAgent[row.key]?.length ?? 0
      return
    }
    const next = new Set<string>()
    for (const row of ROWS) {
      const count = notificationsByAgent[row.key]?.length ?? 0
      if (count > (prevCountsRef.current[row.key] ?? 0)) next.add(row.key)
      prevCountsRef.current[row.key] = count
    }
    if (next.size === 0) return
    // Sync-from-external-data pattern: this state exists purely to reflect
    // a transient change detected in props, same convention used elsewhere
    // in this file and in useChat.ts's session-restore effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setArrived(next)
    const t = setTimeout(() => setArrived(new Set()), 2900)
    return () => clearTimeout(t)
  }, [notificationsByAgent, notificationsLoaded])

  useEffect(() => {
    // Sync-from-prop: agentTarget can change from outside this component
    // (e.g. restored from a persisted session on mount) — same documented
    // pattern as useChat.ts's session-restore effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setExpanded(agentTarget ?? "null")
  }, [agentTarget])

  const channelsFor = (type: string | null) =>
    type ? [...new Set(deployments.filter((d) => d.agentType === type && isExternalDeployment(d)).map((d) => d.kind))] : []

  // The Room has no agent of its own (agentTarget is null there), which equals
  // the Aivory Console row's type: without this the Aivory click read as "already
  // here" and only toggled the dropdown instead of leaving the Room.
  const inRoom = roomSessionId != null && currentSessionId === roomSessionId

  const openAgent = (row: Row) => {
    const threads = sessionsByAgent[row.key] ?? []
    if (row.type === agentTarget && !missionControlActive && !inRoom) {
      setExpanded((e) => (e === row.key ? "" : row.key))
      return
    }
    setExpanded(row.key)
    onExitMissionControl?.()
    const own = pickDirectThread(threads, row.type, roomSessionId)
    if (own) {
      switchSession(own.id)
      // switchSession no-ops when that thread is already open, and a shared
      // thread would have restored its owner — pin the agent that was clicked.
      setAgentTarget(row.type)
    } else {
      handleNewChat()
      setAgentTarget(row.type)
    }
  }

  const startThread = (row: Row, e: React.MouseEvent) => {
    e.stopPropagation()
    setExpanded(row.key)
    onExitMissionControl?.()
    handleNewChat()
    setAgentTarget(row.type)
  }

  const q = query.trim().toLowerCase()
  const matchesQuery = (row: Row, threads: ChatSession[]) =>
    !q ||
    row.title.toLowerCase().includes(q) ||
    row.role.toLowerCase().includes(q) ||
    threads.some((t) => (t.title || "").toLowerCase().includes(q))

  if (collapsed) {
    // Folded keeps what you may need at a glance: the Console, the open agent and
    // anyone working right now. Everyone else sits behind one stack button.
    const keeps = (row: (typeof ROWS)[number]) =>
      row.type === null ||
      (!missionControlActive && !inRoom && row.type === agentTarget) ||
      row.type === streamingAgentType ||
      !!activeRunsByAgentType[row.type]
    const shown = stack.folded ? ROWS.filter(keeps) : ROWS
    const hidden = stack.folded ? ROWS.filter((row) => !keeps(row)) : []
    const hiddenPending = hidden.reduce((n, row) => n + (notificationsByAgent[row.key]?.length ?? 0), 0)
    return (
      <div className="flex h-full w-full flex-col items-center bg-surface-1 pt-4">
        <button
          onClick={onToggleCollapse}
          aria-label="Expand agent column"
          title="Expand agent column"
          className="mb-3 grid h-[26px] w-[26px] shrink-0 place-items-center rounded-[8px] text-white/50 transition-colors hover:bg-white/[0.06] hover:text-white"
        >
          <ChevronRight className="h-[14px] w-[14px]" />
        </button>
        <button
          onClick={onOpenMissionControl}
          title="Mission Control"
          aria-label="Mission Control"
          className={`mb-3 grid h-9 w-9 shrink-0 place-items-center rounded-full transition-[box-shadow] ${
            missionControlActive ? "bg-white/[0.08] ring-2 ring-white/25" : "text-white/40 hover:bg-white/[0.06] hover:text-white"
          }`}
        >
          <LayoutGrid className="h-[16px] w-[16px]" />
        </button>
        <div className="flex flex-1 flex-col items-center gap-[6px] overflow-y-auto pb-4">
          {shown.map((row) => {
            const isActiveAgent = !missionControlActive && !inRoom && row.type === agentTarget
            const pending = notificationsByAgent[row.key]?.length ?? 0
            const isConsole = row.type === null
            const isThinkingHere = row.type === streamingAgentType
            const isRunningElsewhere = !isThinkingHere && row.type !== null && !!activeRunsByAgentType[row.type]
            const isInteracting = isThinkingHere || isRunningElsewhere
            return (
              <button
                key={row.key}
                onClick={() => openAgent(row)}
                title={row.title === row.role ? row.title : `${row.title} — ${row.role}`}
                style={isInteracting ? glowStyle(row.type) : undefined}
                className={`relative grid h-9 w-9 shrink-0 place-items-center rounded-full transition-[background-color,box-shadow] ${
                  isInteracting ? "agent-glow-ring" : ""
                } ${
                  isConsole
                    ? ""
                    : isActiveAgent
                      ? "ring-2 ring-white/25"
                      : "hover:ring-2 hover:ring-white/10"
                }`}
              >
                {isThinkingHere ? (
                  <div className="grid h-full w-full place-items-center rounded-full bg-white/[0.06]">
                    <ThinkingDots size={11} dotSize={1.8} />
                  </div>
                ) : (
                  <AgentAvatar type={row.type} size={36} />
                )}
                {isRunningElsewhere && (
                  <span className="absolute bottom-0 right-0 h-[9px] w-[9px] animate-pulse rounded-full border-2 border-surface-1 bg-emerald-400" />
                )}
                {pending > 0 && (
                  <span
                    className={`absolute -right-0.5 -top-0.5 rounded-full bg-amber px-[4px] text-[9px] font-bold leading-[13px] text-[#18181b] ${
                      arrived.has(row.key) ? "pending-badge-arrived" : ""
                    }`}
                  >
                    {formatBadgeCount(pending)}
                  </span>
                )}
              </button>
            )
          })}
          {stack.folded && hidden.length > 0 ? (
            <button
              type="button"
              onClick={stack.toggle}
              aria-expanded={false}
              aria-label={`Show ${hidden.length} more agents`}
              title={`Show ${hidden.length} more agents`}
              className="notification-card-in relative mt-1 flex shrink-0 flex-col items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] px-[5px] pb-1 pt-[5px] transition-[background-color,transform] duration-150 ease-out hover:bg-white/[0.08] active:scale-[0.97]"
            >
              <span aria-hidden="true" className="flex flex-col items-center">
                {hidden.slice(0, 3).map((row, i) => (
                  <span key={row.key} className={`rounded-full ring-2 ring-surface-1 ${i > 0 ? "-mt-4" : ""}`} style={{ zIndex: 3 - i }}>
                    <AgentAvatar type={row.type} size={26} />
                  </span>
                ))}
              </span>
              <span className="flex items-center text-[10px] font-semibold leading-none text-white/60">
                +{hidden.length}
                <ChevronDown className="h-[11px] w-[11px]" />
              </span>
              {hiddenPending > 0 && (
                <span className="absolute -right-1.5 -top-1 z-10 rounded-full bg-[#FF3B30] px-[4px] text-[9px] font-bold leading-[14px] text-white">
                  {formatBadgeCount(hiddenPending)}
                </span>
              )}
            </button>
          ) : (
            <button
              type="button"
              onClick={stack.toggle}
              aria-expanded={true}
              aria-label="Fold agent list"
              title="Fold agent list"
              className="mt-1 grid h-7 w-7 shrink-0 place-items-center rounded-full border border-white/10 bg-white/[0.04] text-white/55 transition-[background-color,transform] duration-150 ease-out hover:bg-white/[0.08] hover:text-white active:scale-[0.97]"
            >
              <ChevronUp className="h-[14px] w-[14px]" />
            </button>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="flex h-full w-full flex-col bg-surface-1">
      <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-transparent bg-surface-1/70 px-4 backdrop-blur-xl">
        {/* Not <h2> — a global `main h2` style overrides Tailwind's own
            font-size on any heading tag, forcing this to 24px regardless of
            the class here. This is chrome, not a page heading. */}
        <span className="text-[13px] font-medium leading-none text-white/50">Your agents</span>
        <button
          onClick={onToggleCollapse}
          aria-label="Collapse agent column"
          title="Collapse agent column"
          className="grid h-[22px] w-[22px] shrink-0 place-items-center rounded-[7px] text-white/30 transition-colors hover:bg-white/[0.08] hover:text-white"
        >
          <ChevronLeft className="h-[13px] w-[13px]" />
        </button>
      </div>
      <div className="px-4 pt-4 pb-3">
        <button
          onClick={onOpenMissionControl}
          className={`flex h-11 w-full items-center gap-[9px] rounded-full px-[13px] text-left transition-colors ${
            missionControlActive ? "bg-white/[0.09]" : "bg-white/[0.045] hover:bg-white/[0.08]"
          }`}
        >
          <LayoutGrid className={`h-[15px] w-[15px] shrink-0 ${missionControlActive ? "text-white" : "text-white/45"}`} />
          <span
            className={`text-[13px] leading-none ${missionControlActive ? "font-medium text-white" : "font-normal text-white/70"}`}
          >
            Mission Control
          </span>
        </button>
      </div>
      <div className="px-4 pb-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-[14px] w-[14px] -translate-y-1/2 text-white/35" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search agents and threads"
            aria-label="Search agents and threads"
            className="w-full h-11 rounded-[9px] border border-line bg-white/[0.04] pl-9 pr-[11px] text-[12.5px] font-light text-white placeholder:text-white/30 focus:border-accent/40 focus:bg-white/[0.06] focus:outline-none"
          />
        </div>
      </div>
      <div className="flex-1 overflow-y-auto px-[10px] pb-4 pt-1 scrollbar-invisible">
        {ROWS.map((row) => {
          const threads = sessionsByAgent[row.key] ?? []
          if (!matchesQuery(row, threads)) return null
          const isOpen = expanded === row.key
          const isActiveAgent = !missionControlActive && !inRoom && row.type === agentTarget
          const channels = channelsFor(row.type)
          const pending = notificationsByAgent[row.key]?.length ?? 0
          const mostRecent = threads[0]
          const isThinkingHere = row.type === streamingAgentType
          const isRunningElsewhere = !isThinkingHere && row.type !== null && !!activeRunsByAgentType[row.type]
          return (
            <div key={row.key} className="mb-0.5 w-full">
              <button
                onClick={() => openAgent(row)}
                title={row.title === row.role ? undefined : row.role}
                className={`group flex min-h-11 w-full gap-[9px] rounded-[10px] px-[9px] text-left transition-colors ${
                  // The Aivory Console row stays transparent (same as the
                  // column background) so it reads as invisible — only the
                  // other agents get the selected highlight.
                  row.type === null
                    ? "hover:bg-white/[0.04]"
                    : isActiveAgent
                      ? "bg-white/[0.09]"
                      : "hover:bg-white/[0.04]"
                } ${isOpen ? "items-center py-[10px]" : "items-start py-[8px]"}`}
              >
                {/* The dropdown toggle is its own control: it only opens or
                    closes this agent's thread list. It used to fall through to
                    the row click, which switched thread (and left the Room)
                    for any agent that wasn't already active. */}
                <span
                  role="button"
                  aria-label={isOpen ? `Hide ${row.title} threads` : `Show ${row.title} threads`}
                  aria-expanded={isOpen}
                  onClick={(e) => {
                    e.stopPropagation()
                    setExpanded((cur) => (cur === row.key ? "" : row.key))
                  }}
                  className="grid h-[20px] w-[20px] shrink-0 place-items-center self-center rounded-[6px] text-white/30 hover:bg-white/[0.08] hover:text-white/70"
                >
                  <ChevronRight className={`h-[12px] w-[12px] transition-transform ${isOpen ? "rotate-90" : ""}`} />
                </span>
                <span
                  className={`relative shrink-0 rounded-full ${isThinkingHere || isRunningElsewhere ? "agent-glow-ring" : ""}`}
                  style={isThinkingHere || isRunningElsewhere ? glowStyle(row.type) : undefined}
                >
                  <AgentAvatar type={row.type} size={30} />
                  {isRunningElsewhere && (
                    <span className="absolute bottom-0 right-0 h-[8px] w-[8px] animate-pulse rounded-full border-2 border-surface-1 bg-emerald-400" />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-[6px]">
                    <span
                      className={`min-w-0 flex-1 truncate text-[13.5px] leading-none ${isActiveAgent ? "font-medium text-white" : "font-normal text-white/80"}`}
                    >
                      {row.title}
                    </span>
                    {(row.enterprise || row.minTier) && <Lock className="h-[10.5px] w-[10.5px] shrink-0 text-amber-warn/90" />}
                    {mostRecent && (
                      <span className="shrink-0 text-[10.5px] font-light tabular-nums text-white/30">
                        {relativeTime(mostRecent.updatedAt)}
                      </span>
                    )}
                  </span>
                  {/* Preview baris ini redundan saat row expanded — thread di
                      bawahnya sudah render lastPreview yang sama (Hello!
                      Welcome...). Tampilkan hanya saat collapsed agar header
                      tetap 1 baris dan seimbang dengan icon 30px. Thinking
                      tetap tampil meski expanded. */}
                  {isThinkingHere ? (
                    <span className="mt-[2px] flex items-center gap-[5px]">
                      <ThinkingDots size={9} dotSize={1.6} />
                      <span className="truncate text-[12px] font-light text-white/45">thinking…</span>
                    </span>
                  ) : isRunningElsewhere ? (
                    <span className="mt-[2px] flex items-center gap-[5px]">
                      <span className="h-[6px] w-[6px] shrink-0 animate-pulse rounded-full bg-emerald-400" />
                      <span className="truncate text-[12px] font-light text-white/45">running…</span>
                    </span>
                  ) : !isOpen ? (
                    <span className="mt-[2px] block truncate text-[12px] font-light leading-none text-white/35">
                      {mostRecent ? lastPreview(mostRecent, { maxLen: 44, emptyText: "No messages yet" }) : "No conversations yet"}
                    </span>
                  ) : null}
                </span>
                <span className="flex shrink-0 items-center gap-[6px] self-center">
                  {pending > 0 && (
                    <span
                      className={`rounded-full bg-amber/13 px-[6px] py-[1px] text-[10.5px] font-semibold text-amber ${
                        arrived.has(row.key) ? "pending-badge-arrived" : ""
                      }`}
                    >
                      {formatBadgeCount(pending)}
                    </span>
                  )}
                  <span
                    onClick={(e) => startThread(row, e)}
                    role="button"
                    aria-label={`New thread with ${row.title}`}
                    className="grid h-[20px] w-[20px] shrink-0 place-items-center rounded-[7px] text-white/30 opacity-0 transition-opacity hover:bg-white/[0.1] hover:text-white group-hover:opacity-100"
                  >
                    <Plus className="h-[12px] w-[12px]" />
                  </span>
                </span>
              </button>

              {isOpen && (
                <div className="flex flex-col gap-[1px] py-[2px] pl-[26px]">
                  {threads.length === 0 ? (
                    <span className="px-[10px] py-1 text-[12px] font-light text-white/25">No threads yet</span>
                  ) : (
                    threads.map((t) => {
                      const active = !missionControlActive && t.id === currentSessionId
                      return (
                        <div
                          key={t.id}
                          className={`group/thread flex items-center gap-[4px] rounded-[8px] pr-[6px] transition-colors ${
                            active ? "bg-white/[0.05]" : "hover:bg-white/[0.035]"
                          }`}
                        >
                          <button
                            onClick={() => {
                              onExitMissionControl?.()
                              switchSession(t.id)
                            }}
                            className="min-w-0 flex-1 py-[5px] pl-[10px] text-left"
                          >
                            <span
                              className={`block truncate text-[12.5px] font-light ${
                                active ? "text-white" : "text-white/45 group-hover/thread:text-white/70"
                              }`}
                            >
                              {t.title || "New chat"}
                            </span>
                            <span className="block truncate text-[11px] font-light text-white/25">
                              {lastPreview(t, { maxLen: 44, emptyText: "No messages yet" })} · {relativeTime(t.updatedAt)}
                            </span>
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation()
                              if (confirm(`Delete "${t.title || "New chat"}"? This cannot be undone.`)) {
                                deleteThread(t.id)
                              }
                            }}
                            aria-label={`Delete ${t.title || "thread"}`}
                            className="grid h-[20px] w-[20px] shrink-0 place-items-center self-start rounded-[6px] text-white/25 opacity-0 transition-opacity hover:bg-white/[0.1] hover:text-white/80 group-hover/thread:opacity-100"
                          >
                            <Trash2 className="h-[11px] w-[11px]" />
                          </button>
                        </div>
                      )
                    })
                  )}
                </div>
              )}
              {isOpen && channels.length > 0 && (
                <div className="flex items-center gap-[6px] px-[10px] pb-1 pl-[26px]">
                  {channels.map((k) =>
                    CHANNEL_ICON[k] ? (
                      <Image key={k} src={asset(CHANNEL_ICON[k])} alt={k} width={12} height={12} className="rounded-[2px] opacity-70" />
                    ) : (
                      <span key={k} className="text-[10px] uppercase tracking-wider text-white/25">{k}</span>
                    )
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
