"use client"

/**
 * Phone-width navigation (< 768px). The sidebar becomes an off-canvas drawer
 * and this top bar holds the button that opens it. On md and up the bar is
 * hidden and the sidebar keeps its own expand/collapse toggle.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react"
import Image from "next/image"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { ChevronLeft, Menu } from "lucide-react"
import { useIosApp } from "@/components/app/IosDock"
import { useSay } from "@/hooks/useSay"
import { asset } from "@/lib/asset"

type MobileNav = { open: boolean; setOpen: (open: boolean) => void }
const Ctx = createContext<MobileNav>({ open: false, setOpen: () => {} })

export function MobileNavProvider({ children }: { children: ReactNode }) {
  const [open, setOpenState] = useState(false)
  // The iOS app has no web sidebar: its places are the dock and Settings. The drawer must never open there.
  const ios = useIosApp()
  const setOpen = useCallback((o: boolean) => setOpenState(o && !ios), [ios])

  // Close on navigation (also covers links outside the nav, e.g. the profile menu).
  const pathname = usePathname()
  const [lastPath, setLastPath] = useState(pathname)
  if (pathname !== lastPath) {
    setLastPath(pathname)
    setOpenState(false)
  }

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpenState(false)
    // Rotating or widening past md leaves no drawer to close; reset it.
    const mq = window.matchMedia("(min-width: 768px)")
    const onMq = () => mq.matches && setOpenState(false)
    window.addEventListener("keydown", onKey)
    mq.addEventListener("change", onMq)
    return () => {
      window.removeEventListener("keydown", onKey)
      mq.removeEventListener("change", onMq)
    }
  }, [open])

  const value = useMemo(() => ({ open, setOpen }), [open, setOpen])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export const useMobileNav = () => useContext(Ctx)

/** Dock tabs draw their own headers; every other page in the iOS app gets a back bar. */
const DOCK_EXACT_ROUTES = ["/crm", "/workspace"]
const DOCK_PREFIX_ROUTES = ["/console", "/inbox", "/settings"]

export function MobileTopBar() {
  const { open, setOpen } = useMobileNav()
  const ios = useIosApp()
  const say = useSay()
  const pathname = usePathname()
  if (ios) {
    // "/" only exists for the instant before it redirects to the Console: no back bar over it.
    if (
      pathname === "/" ||
      DOCK_EXACT_ROUTES.includes(pathname) ||
      DOCK_PREFIX_ROUTES.some((r) => pathname === r || pathname.startsWith(`${r}/`))
    ) return null
    // Companies and people open from the CRM tab, so back goes there and not to Settings.
    const back = pathname?.startsWith("/crm/")
      ? { href: `/crm`, label: "CRM" }
      : { href: "/settings", label: say("Settings", "Pengaturan") }
    return (
      <div data-mobile-topbar className="flex shrink-0 items-center px-3" style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 6px)" }}>
        <Link href={back.href} className="inline-flex min-h-11 items-center gap-1 text-sm text-[#9aabb1]" style={{ textDecoration: "none" }}>
          <ChevronLeft className="h-[18px] w-[18px]" aria-hidden="true" />
          {back.label}
        </Link>
      </div>
    )
  }
  return (
    <div data-mobile-topbar className="flex h-12 shrink-0 items-center gap-2 border-b border-white/5 bg-[var(--bg-elevated)] px-2 md:hidden">
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open menu"
        aria-expanded={open}
        aria-controls="app-sidebar"
        className="flex h-10 w-10 items-center justify-center rounded-lg text-zinc-300 transition-colors hover:bg-white/5 hover:text-zinc-100 active:scale-[0.97]"
      >
        <Menu className="h-5 w-5" />
      </button>
      <Image src={asset("/Aivory_logo_2026.svg?v=20261104")} alt="Aivory" width={91} height={13} className="h-[13px] w-auto object-contain" />
    </div>
  )
}
