"use client"

/**
 * The side panel of Console in the iOS app. The web shows it as a column to the right of the chat
 * (AgentRail: approvals waiting, what the agent is running, its tasks); the phone layout hides that
 * column, so the header's panel button opens the same content from the right. Swipe right to close.
 * The rail is only mounted while the panel is open, so it does not poll in the background.
 */
import { useRef } from "react"
import { useSay } from "@/hooks/useSay"

export default function IosRailPanel({ open, onClose, children }: { open: boolean; onClose: () => void; children: React.ReactNode }) {
  const say = useSay()
  const swipe = useRef<{ x: number; y: number } | null>(null)
  const start = (e: React.TouchEvent) => {
    swipe.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }
  }
  const move = (e: React.TouchEvent) => {
    const s = swipe.current
    if (!s) return
    const dx = e.touches[0].clientX - s.x
    const dy = Math.abs(e.touches[0].clientY - s.y)
    if (dx > 56 && dx > dy * 1.5) {
      swipe.current = null
      onClose()
    }
  }
  return (
    <div className="ios-panel ios-panel--right" data-open={open || undefined} aria-hidden={!open}>
      <div className="ios-panel__scrim" onClick={onClose} />
      <aside className="ios-panel__sheet" data-no-swipe="" aria-label={say("Side panel", "Panel samping")} onTouchStart={start} onTouchMove={move}>
        {open && children}
      </aside>
    </div>
  )
}
