"use client"

/**
 * Swipe is the default way to move around the iOS app, like the Claude app:
 *  - on a dock tab (Console, Inbox, CRM, Rooms) a sideways swipe moves to the neighbouring tab;
 *  - on any other page a swipe right from the left edge goes back to the previous page.
 * Touches that belong to something else are left alone: text fields, horizontally scrolling strips,
 * the history panel and sheets (anything inside `[data-no-swipe]`). Console keeps its own left-edge
 * swipe for the history panel; going "before" the first tab does nothing, so the two never collide.
 */
import { useEffect } from "react"
import { usePathname, useRouter } from "next/navigation"

export const SWIPE_TABS = ["/console", "/inbox", "/crm", "/workspace"]

const EDGE = 28
const DISTANCE = 72

function belongsToSomethingElse(el: EventTarget | null): boolean {
  let node = el instanceof Element ? el : null
  while (node && node !== document.body) {
    if (node.matches("input, textarea, select, [contenteditable=''], [contenteditable='true'], [data-no-swipe]")) return true
    if (node instanceof HTMLElement && node.scrollWidth > node.clientWidth + 2) {
      const ox = getComputedStyle(node).overflowX
      if (ox === "auto" || ox === "scroll") return true
    }
    node = node.parentElement
  }
  return false
}

export function swipeTarget(pathname: string, dx: number, fromEdge: boolean): { kind: "tab"; href: string } | { kind: "back" } | null {
  const i = SWIPE_TABS.findIndex((t) => pathname === t || pathname.startsWith(`${t}/`))
  if (i === -1) return dx > 0 && fromEdge ? { kind: "back" } : null
  // A page inside a tab (a deal in CRM) goes back to its tab, not on to the neighbouring one.
  if (dx > 0 && pathname !== SWIPE_TABS[i]) return fromEdge ? { kind: "back" } : null
  const next = dx > 0 ? i - 1 : i + 1
  return SWIPE_TABS[next] ? { kind: "tab", href: SWIPE_TABS[next] } : null
}

export function useIosSwipeNav(active: boolean) {
  const router = useRouter()
  const pathname = usePathname() ?? ""

  useEffect(() => {
    if (!active) return
    let s: { x: number; y: number; edge: boolean; go: ReturnType<typeof swipeTarget> } | null = null
    const down = (e: TouchEvent) => {
      if (e.touches.length !== 1 || belongsToSomethingElse(e.target)) return void (s = null)
      const t = e.touches[0]
      s = { x: t.clientX, y: t.clientY, edge: t.clientX <= EDGE, go: null }
    }
    const move = (e: TouchEvent) => {
      if (!s) return
      const t = e.touches[0]
      const dx = t.clientX - s.x
      const dy = Math.abs(t.clientY - s.y)
      if (dy > 48 && dy > Math.abs(dx)) return void (s = null)
      if (Math.abs(dx) >= DISTANCE && Math.abs(dx) >= dy * 2) {
        s.go = swipeTarget(pathname, dx, s.edge)
      } else {
        s.go = null
      }
    }
    const end = () => {
      const go = s?.go ?? null
      s = null
      if (!go) return
      if (go.kind === "tab") router.push(go.href)
      else if (window.history.length > 1) router.back()
      else router.push("/settings")
    }
    const cancel = () => {
      s = null
    }
    document.addEventListener("touchstart", down, { passive: true })
    document.addEventListener("touchmove", move, { passive: true })
    document.addEventListener("touchend", end, { passive: true })
    document.addEventListener("touchcancel", cancel, { passive: true })
    return () => {
      document.removeEventListener("touchstart", down)
      document.removeEventListener("touchmove", move)
      document.removeEventListener("touchend", end)
      document.removeEventListener("touchcancel", cancel)
    }
  }, [active, pathname, router])
}
