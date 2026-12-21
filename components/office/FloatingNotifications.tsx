"use client"
/**
 * While the rail is collapsed, a notification that has just arrived floats in
 * at the top right, below the header. Only new arrivals: whatever was already
 * waiting is covered by the red counter on the rail avatar, and anything that
 * arrives while the rail is open is simply in the rail.
 */
import { useCallback, useEffect, useRef, useState } from "react"
import { IoCheckmarkCircle, IoChatbubbleEllipses, IoClose, IoWarning } from "react-icons/io5"
import { NotificationCard } from "@/components/office/NotificationCard"
import { AgentAvatar } from "@/components/office/AgentAvatar"
import { describeTool, type PendingApproval } from "@/lib/agentApprovals"
import type { Notification } from "@/types/notifications"

/** The feed's sources load one by one after mount; none of that is "new". */
export const SETTLE_MS = 8000
/** A reply is information; everything else stays until dealt with. */
export const AUTO_DISMISS_MS = 6000
const MAX_CARDS = 3

export interface IncomingNotification {
  key: string
  agentType: string
  item: Notification
}

/** Reply ids are per thread, so the timestamp is what makes the next reply new. */
const keyOf = (n: Notification) => (n.kind === "activity" ? `${n.id}@${n.updatedAt}` : n.id)

export function useIncomingNotifications(
  feed: Record<string, Notification[]>,
  currentAgent: string | null,
  collapsed: boolean,
) {
  const seen = useRef(new Set<string>())
  const [settled, setSettled] = useState(false)
  const [queue, setQueue] = useState<string[]>([])

  useEffect(() => {
    const id = setTimeout(() => setSettled(true), SETTLE_MS)
    return () => clearTimeout(id)
  }, [])

  // The same items the rail itself shows: the open agent's, every other
  // agent's (see summarizeElsewhere), and approvals from anywhere.
  const current = currentAgent ?? "null"
  const present = new Map<string, IncomingNotification>()
  for (const [agentType, items] of Object.entries(feed)) {
    const hidden = agentType === "null" && current !== "null"
    for (const item of items) {
      if (hidden && item.kind !== "approval") continue
      present.set(keyOf(item), { key: keyOf(item), agentType, item })
    }
  }
  const signature = [...present.keys()].join("|")

  useEffect(() => {
    const fresh = signature ? signature.split("|").filter((k) => !seen.current.has(k)) : []
    fresh.forEach((k) => seen.current.add(k))
    if (settled && collapsed && fresh.length > 0) setQueue((q) => [...fresh, ...q])
  }, [signature, settled, collapsed])

  // Opening the rail shows everything, so nothing stays floating. Adjusted during
  // render rather than in an effect, so no stale card is painted first.
  const [wasCollapsed, setWasCollapsed] = useState(collapsed)
  if (wasCollapsed !== collapsed) {
    setWasCollapsed(collapsed)
    if (!collapsed) setQueue([])
  }

  const dismiss = useCallback((key: string) => setQueue((q) => q.filter((k) => k !== key)), [])

  const cards = queue
    .map((k) => present.get(k))
    .filter((c): c is IncomingNotification => c !== undefined)
    .slice(0, MAX_CARDS)

  return { cards, dismiss }
}

function FloatingCard({
  card,
  mine,
  agentName,
  onDismiss,
  onExpand,
  onOpenThread,
  onOpenAgent,
  onResolveApproval,
}: {
  card: IncomingNotification
  /** The item belongs to the agent whose rail this is. */
  mine: boolean
  agentName: string
  onDismiss: (key: string) => void
  onExpand?: () => void
  onOpenThread: (sessionId: string) => void
  onOpenAgent?: (agentType: string) => void
  onResolveApproval?: (approval: PendingApproval, decision: "approve" | "deny") => Promise<void>
}) {
  const { key, item, agentType } = card
  const [busy, setBusy] = useState<"approve" | "deny" | null>(null)
  const [failed, setFailed] = useState(false)
  const [held, setHeld] = useState(false)

  useEffect(() => {
    if (item.kind !== "activity" || held) return
    const id = setTimeout(() => onDismiss(key), AUTO_DISMISS_MS)
    return () => clearTimeout(id)
  }, [item.kind, key, held, onDismiss])

  const decide = async (approval: PendingApproval, decision: "approve" | "deny") => {
    if (!onResolveApproval || busy) return
    setBusy(decision)
    setFailed(false)
    try {
      await onResolveApproval(approval, decision)
      onDismiss(key)
    } catch {
      setFailed(true)
    } finally {
      setBusy(null)
    }
  }

  const title =
    item.kind === "approval"
      ? describeTool(item.approval.tool_name)
      : item.kind === "activity"
        ? `New reply in “${item.title}”`
        : item.kind === "connection"
          ? `${item.serverName} ${item.state === "failed" ? "connection stopped working" : "API key is expiring"}`
          : item.kind === "status"
            ? `Scheduled run “${item.title}” isn’t running`
            : item.title

  const tone = item.kind === "activity" ? "info" : item.kind === "approval" || item.kind === "connection" ? "warn" : "error"
  const glyph =
    item.kind === "approval" ? (
      <IoCheckmarkCircle className="h-[16px] w-[16px]" />
    ) : item.kind === "activity" ? (
      <IoChatbubbleEllipses className="h-[15px] w-[15px]" />
    ) : (
      <IoWarning className="h-[16px] w-[16px]" />
    )

  const open = () => {
    onDismiss(key)
    if (item.kind === "activity") onOpenThread(item.sessionId)
    else if (!mine && onOpenAgent) onOpenAgent(agentType)
    else onExpand?.()
  }

  const pill = "rounded-full px-3 py-1 text-[11.5px] disabled:opacity-50"

  return (
    <div
      className="glass-pop relative rounded-[16px] bg-[rgb(24_32_36/0.6)] backdrop-blur-xl shadow-[inset_0_1px_0_rgb(255_255_255/0.2),0_12px_32px_rgba(0,0,0,0.45)]"
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
    >
      <NotificationCard
        tone={tone}
        badge={agentType === "null" ? undefined : agentName}
        icon={agentType === "null" ? glyph : <AgentAvatar type={agentType} size={18} />}
        title={title}
        subtitle={item.kind === "approval" ? "Waiting for your decision." : undefined}
        actions={
          <div className="flex flex-wrap items-center gap-1.5">
            {item.kind === "approval" && onResolveApproval && (
              <>
                <button type="button" disabled={busy !== null} onClick={() => void decide(item.approval, "approve")} className={`${pill} border border-white/[0.14] bg-white/[0.12] font-semibold text-white hover:bg-white/[0.18]`}>
                  {busy === "approve" ? "Approving…" : "Approve"}
                </button>
                <button type="button" disabled={busy !== null} onClick={() => void decide(item.approval, "deny")} className={`${pill} border border-white/10 text-white/70 hover:bg-white/[0.06]`}>
                  {busy === "deny" ? "Denying…" : "Deny"}
                </button>
              </>
            )}
            <button type="button" onClick={open} className={`${pill} font-semibold text-white/85 hover:bg-white/[0.06]`}>
              {item.kind === "activity" ? "Open thread" : mine ? "View" : `Go to ${agentName}`}
            </button>
            {failed && <span className="text-[11px] text-red-300/80">Couldn&apos;t send your decision — try again.</span>}
          </div>
        }
      />
      <button
        type="button"
        aria-label="Dismiss notification"
        onClick={() => onDismiss(key)}
        className="absolute right-2 top-2 grid h-[22px] w-[22px] place-items-center rounded-full text-white/45 hover:bg-white/10 hover:text-white"
      >
        <IoClose className="h-[14px] w-[14px]" />
      </button>
    </div>
  )
}

export function FloatingNotifications({
  cards,
  currentAgent,
  nameOf,
  ...handlers
}: {
  cards: IncomingNotification[]
  currentAgent: string | null
  nameOf: (agentType: string) => string
  onDismiss: (key: string) => void
  onExpand?: () => void
  onOpenThread: (sessionId: string) => void
  onOpenAgent?: (agentType: string) => void
  onResolveApproval?: (approval: PendingApproval, decision: "approve" | "deny") => Promise<void>
}) {
  return (
    // Below the 48px header and left of the 56px rail stub, so it covers neither.
    <div aria-live="polite" className="fixed right-[68px] top-[60px] z-40 flex w-[300px] flex-col gap-2">
      {cards.map((card) => (
        <FloatingCard
          key={card.key}
          card={card}
          mine={card.agentType === (currentAgent ?? "null")}
          agentName={card.agentType === "null" ? "Aivory" : nameOf(card.agentType)}
          {...handlers}
        />
      ))}
    </div>
  )
}
