"use client"

/**
 * The bottom dock of the Aivory iOS app: a floating Liquid Glass capsule with the main
 * places of the app. It exists only inside the iOS shell (`window.__AIVORY_APP__.platform
 * === "ios"`, set by the shell before the page loads); the website never renders it.
 *
 * The glass itself lives in `styles/ios-app.css` (`.ios-dock`). Glyphs are the two-layer
 * solid icons from the design source (desktop/aivory-ios-design).
 */
import { useIosSwipeNav } from "@/components/app/useIosSwipeNav"
import Link from "next/link"
import { useSay } from "@/hooks/useSay"
import { usePathname, useRouter } from "next/navigation"
import { useEffect, useSyncExternalStore, type ReactNode } from "react"
import { useAgentApprovals } from "@/hooks/useAgentApprovals"
import { pushOpenPath, refreshPushRegistration } from "@/lib/iosPush"

type Item = { key: string; label: string; href: string; match: string; icon: ReactNode; activeIcon: ReactNode }

const ICON = { width: 26, height: 26, viewBox: "0 0 24 24", "aria-hidden": true } as const
const LINE = { fill: "none", stroke: "currentColor", strokeWidth: 1.9, strokeLinecap: "round", strokeLinejoin: "round" } as const
const SOLID = { fill: "currentColor", stroke: "currentColor", strokeWidth: 1.9, strokeLinejoin: "round" } as const

/** Outline glyphs, filled solid for the place you are in. */
function glyph(shapes: ReactNode, solid: boolean) {
  return (
    <svg {...ICON}>
      <g {...(solid ? SOLID : LINE)}>{shapes}</g>
    </svg>
  )
}

const bubble = <path d="M12 3.800a8.200 8.200 0 00-7.100 12.300L3.800 20.200l4.100-1.100A8.200 8.200 0 1012 3.800z" />
const tray = <path d="M3.500 13l2.600-7.200A2 2 0 018 4.500h8a2 2 0 011.900 1.300L20.500 13v4.500a2 2 0 01-2 2h-13a2 2 0 01-2-2zM3.500 13H8a4 4 0 008 0h4.500" />
const trayLip = <path fill="none" stroke="#0e1315" d="M3.500 13H8a4 4 0 008 0h4.500" />
const people = (
  <>
    <circle cx="9" cy="8" r="3.600" />
    <path d="M2.800 19.500c0-3.500 2.600-5.800 6.200-5.800s6.200 2.300 6.200 5.800z" />
    <path d="M15.500 4.800a3.300 3.300 0 010 6.400M17.500 14c2.300.6 3.700 2.500 3.700 5.500" fill="none" />
  </>
)
const tiles = (
  <>
    <rect x="3.800" y="3.800" width="6.900" height="6.900" rx="2.200" />
    <rect x="13.300" y="3.800" width="6.900" height="6.900" rx="3.400" />
    <rect x="3.800" y="13.300" width="6.900" height="6.900" rx="2.200" />
    <rect x="13.300" y="13.300" width="6.900" height="6.900" rx="2.200" />
  </>
)

const bubbles = (
  <>
    <path d="M9 3.800a6.300 6.300 0 00-5.400 9.500L2.800 16.500l3.300-.9A6.300 6.300 0 109 3.800z" />
    <path d="M17.200 9.200a5.400 5.400 0 013.000 8.300l.7 2.700-2.800-.8a5.400 5.400 0 01-6.500-1.100" fill="none" />
  </>
)

const ITEMS: Item[] = [
  { key: "console", label: "Console", href: "/console", match: "/console", icon: glyph(bubble, false), activeIcon: glyph(bubble, true) },
  // The group chat with the agents: a mode of Console, so it shares Console's page.
  { key: "room", label: "Room", href: "/console", match: "/console", icon: glyph(bubbles, false), activeIcon: glyph(bubbles, true) },
  { key: "inbox", label: "Inbox", href: "/inbox", match: "/inbox", icon: glyph(tray, false), activeIcon: glyph(<>{tray}{trayLip}</>, true) },
  { key: "crm", label: "CRM", href: "/crm", match: "/crm", icon: glyph(people, false), activeIcon: glyph(people, true) },
  { key: "rooms", label: "Workspace", href: "/workspace", match: "/workspace", icon: glyph(tiles, false), activeIcon: glyph(tiles, true) },
]

/** Which side of Console a dock tap asked for; Console takes it once it is ready. */
let consoleWish: "room" | "direct" | null = null
export const CONSOLE_WISH_EVENT = "aivory-console-wish"
export function takeConsoleWish() {
  const wish = consoleWish
  consoleWish = null
  return wish
}

/** Console marks <html data-room> while the Room is the open thread. */
const watchRoom = (changed: () => void) => {
  const observer = new MutationObserver(changed)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-room"] })
  return () => observer.disconnect()
}
const readRoom = () => document.documentElement.dataset.room === "1"

const noSubscribe = () => () => {}
const readIos = () =>
  (window as unknown as { __AIVORY_APP__?: { platform?: string } }).__AIVORY_APP__?.platform === "ios"

/** True inside the iOS app shell. The server render and hydration see false; the client then reads the flag the shell set. */
export function useIosApp(): boolean {
  return useSyncExternalStore(noSubscribe, readIos, () => false)
}

/** Pending approvals, polled only inside the app (the hook starts its own poll). */
function ApprovalsBadge() {
  const say = useSay()
  const { total } = useAgentApprovals()
  if (total <= 0) return null
  return <span className="ios-dock__badge" aria-label={say(`${total} waiting`, `${total} menunggu`)}>{total > 9 ? "9+" : total}</span>
}

/**
 * While the keyboard is up the dock steps aside and the composer sits on the keyboard. `data-kbd`
 * on <html> and `--kbd` (the height the keyboard covers) are what the CSS reads.
 */
function useKeyboardState(active: boolean) {
  useEffect(() => {
    if (!active) return
    const root = document.documentElement
    const vv = window.visualViewport
    const editable = (el: Element | null) => !!el && (el.tagName === "TEXTAREA" || el.tagName === "INPUT" || (el as HTMLElement).isContentEditable)
    const sync = () => {
      // WebKit scrolls the page itself to show a focused field and leaves it there; the app never scrolls the document.
      if (window.scrollY !== 0 || window.scrollX !== 0) window.scrollTo(0, 0)
      if (document.scrollingElement && document.scrollingElement.scrollTop !== 0) document.scrollingElement.scrollTop = 0
      // The webview itself shrinks above the keyboard, so the field being focused is the signal.
      const up = editable(document.activeElement)
      if (up) root.dataset.kbd = "1"
      else delete root.dataset.kbd
      // WebKit answers the keyboard by panning the page up. The page is moved back down by the pan
      // (--vvtop) so nothing on screen jumps, and the composer sits on the keyboard (--kbd).
      const kbd = up && vv ? Math.max(0, window.innerHeight - vv.height) : 0
      root.style.setProperty("--kbd", `${Math.round(kbd)}px`)
      root.style.setProperty("--vvtop", up && vv ? `${Math.round(vv.offsetTop)}px` : "0px")
    }
    sync()
    // Tapping the conversation puts the keyboard away, as it does in a native app.
    const dismiss = (e: PointerEvent) => {
      const el = document.activeElement as HTMLElement | null
      if (!editable(el)) return
      if ((e.target as Element | null)?.closest("[data-console-composer],[data-console-dock],button,a")) return
      el?.blur()
    }
    const timers: number[] = []
    const onFocusOut = () => {
      timers.push(window.setTimeout(sync, 50), window.setTimeout(sync, 350))
    }
    document.addEventListener("pointerdown", dismiss)
    document.addEventListener("focusin", sync)
    document.addEventListener("focusout", onFocusOut)
    vv?.addEventListener("resize", sync)
    vv?.addEventListener("scroll", sync)
    window.addEventListener("scroll", sync)
    return () => {
      timers.forEach((id) => window.clearTimeout(id))
      document.removeEventListener("focusin", sync)
      document.removeEventListener("focusout", onFocusOut)
      document.removeEventListener("pointerdown", dismiss)
      vv?.removeEventListener("resize", sync)
      vv?.removeEventListener("scroll", sync)
      window.removeEventListener("scroll", sync)
      delete root.dataset.kbd
    }
  }, [active])
}

export default function IosDock() {
  const ios = useIosApp()
  useKeyboardState(ios)
  useIosSwipeNav(ios)
  // If the user switched notifications on here, register again: APNs may have issued a new token.
  useEffect(() => {
    if (ios) void refreshPushRegistration()
  }, [ios])
  const router = useRouter()
  // Prefetch dock routes on mount so tab switches & swipes don't flash Suspense/chunk loads.
  useEffect(() => {
    if (!ios) return
    ITEMS.forEach((it) => router.prefetch(it.href))
  }, [ios, router])
  // A tapped notification (approvals open the Inbox): the shell reports its `url`.
  useEffect(() => {
    if (!ios) return
    const onOpen = (e: Event) => {
      const path = pushOpenPath((e as CustomEvent).detail)
      if (path) router.push(path)
    }
    window.addEventListener("aivory-push-open", onOpen)
    return () => window.removeEventListener("aivory-push-open", onOpen)
  }, [ios, router])
  const pathname = usePathname() ?? ""
  const inRoom = useSyncExternalStore(watchRoom, readRoom, () => false)
  if (!ios) return null

  return (
    <nav aria-label="Main" className="ios-dock">
      {ITEMS.map((it) => {
        const here = pathname === it.match || pathname.startsWith(`${it.match}/`)
        const active = here && (it.match !== "/console" || (it.key === "room") === inRoom)
        return (
          <Link
            key={it.key}
            href={it.href}
            onClick={() => {
              if (it.match !== "/console") return
              consoleWish = it.key === "room" ? "room" : "direct"
              window.dispatchEvent(new Event(CONSOLE_WISH_EVENT))
            }}
            aria-label={it.label}
            aria-current={active ? "page" : undefined}
            className="ios-dock__item"
            data-active={active || undefined}
          >
            {active ? it.activeIcon : it.icon}
            {it.key === "inbox" && <ApprovalsBadge />}
          </Link>
        )
      })}
    </nav>
  )
}
