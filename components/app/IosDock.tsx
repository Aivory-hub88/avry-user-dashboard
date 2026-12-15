"use client"

/**
 * The bottom dock of the Aivory iOS app: a floating Liquid Glass capsule with the main
 * places of the app. It exists only inside the iOS shell (`window.__AIVORY_APP__.platform
 * === "ios"`, set by the shell before the page loads); the website never renders it.
 *
 * The glass itself lives in `styles/ios-app.css` (`.ios-dock`). Glyphs are the two-layer
 * solid icons from the design source (desktop/aivory-ios-design).
 */
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useSyncExternalStore, type ReactNode } from "react"
import { useAgentApprovals } from "@/hooks/useAgentApprovals"

type Item = { key: string; label: string; href: string; match: string; icon: ReactNode }

const ICON = { width: 22, height: 22, viewBox: "0 0 24 24", "aria-hidden": true } as const

const ITEMS: Item[] = [
  {
    key: "console", label: "Console", href: "/console", match: "/console",
    icon: (
      <svg {...ICON}>
        <path fill="currentColor" fillOpacity=".45" d="M10 3h8a4 4 0 014 4v5a4 4 0 01-4 4v2.500L14.500 16H10a4 4 0 01-4-4V7a4 4 0 014-4z" />
        <path fill="currentColor" d="M6 8h7a4 4 0 014 4v3a4 4 0 01-4 4H9.500L5 22v-3.300A4 4 0 012 15v-3a4 4 0 014-4z" />
      </svg>
    ),
  },
  {
    key: "inbox", label: "Inbox", href: "/inbox", match: "/inbox",
    icon: (
      <svg {...ICON}>
        <rect fill="currentColor" fillOpacity=".45" x="5.500" y="3" width="13" height="11" rx="3.500" />
        <path fill="currentColor" d="M2 13.500A1.500 1.500 0 013.500 12H8a1 1 0 011 1 3 3 0 006 0 1 1 0 011-1h4.500a1.500 1.500 0 011.500 1.500V17a4 4 0 01-4 4H6a4 4 0 01-4-4z" />
      </svg>
    ),
  },
  {
    key: "crm", label: "CRM", href: "/crm", match: "/crm",
    icon: (
      <svg {...ICON}>
        <circle fill="currentColor" fillOpacity=".45" cx="17" cy="8" r="3.200" />
        <path fill="currentColor" fillOpacity=".45" d="M13.500 20c0-4 1.800-7 4-7s4.500 2 4.500 5a2 2 0 01-2 2z" />
        <circle fill="currentColor" cx="9" cy="7.500" r="4.200" />
        <path fill="currentColor" d="M2 18.500C2 15.500 5 13.500 9 13.500s7 2 7 5a2.500 2.500 0 01-2.500 2.500h-9A2.500 2.500 0 012 18.500z" />
      </svg>
    ),
  },
  {
    key: "rooms", label: "Rooms", href: "/workspace", match: "/workspace",
    icon: (
      <svg {...ICON}>
        <rect fill="currentColor" x="3" y="3" width="8" height="8" rx="3" />
        <rect fill="currentColor" fillOpacity=".45" x="13" y="3" width="8" height="8" rx="4" />
        <rect fill="currentColor" fillOpacity=".45" x="3" y="13" width="8" height="8" rx="3" />
        <rect fill="currentColor" x="13" y="13" width="8" height="8" rx="3" />
      </svg>
    ),
  },
]

const noSubscribe = () => () => {}
const readIos = () =>
  (window as unknown as { __AIVORY_APP__?: { platform?: string } }).__AIVORY_APP__?.platform === "ios"

/** True inside the iOS app shell. The server render and hydration see false; the client then reads the flag the shell set. */
export function useIosApp(): boolean {
  return useSyncExternalStore(noSubscribe, readIos, () => false)
}

/** Pending approvals, polled only inside the app (the hook starts its own poll). */
function ApprovalsBadge() {
  const { total } = useAgentApprovals()
  if (total <= 0) return null
  return <span className="ios-dock__badge" aria-label={`${total} waiting`}>{total > 9 ? "9+" : total}</span>
}

export default function IosDock() {
  const ios = useIosApp()
  const pathname = usePathname() ?? ""
  if (!ios) return null

  return (
    <nav aria-label="Main" className="ios-dock">
      {ITEMS.map((it) => {
        const active = pathname === it.match || pathname.startsWith(`${it.match}/`)
        return (
          <Link
            key={it.key}
            href={it.href}
            aria-label={it.label}
            aria-current={active ? "page" : undefined}
            className="ios-dock__item"
            data-active={active || undefined}
          >
            {it.icon}
            {it.key === "inbox" && <ApprovalsBadge />}
            <span className="ios-dock__label">{it.label}</span>
          </Link>
        )
      })}
    </nav>
  )
}
