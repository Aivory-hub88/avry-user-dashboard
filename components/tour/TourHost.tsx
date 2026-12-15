"use client"

/**
 * Mounted once in the root layout. Runs the dashboard tour on a first visit,
 * then each product's own tour the first time its page is opened, and starts
 * the current page's tour whenever the sidebar "Tour" button fires START_TOUR_EVENT.
 * The workspace keeps its own once-only tour for the rooms page; this host only
 * replays the workspace steps on request.
 */
import { useEffect, useRef, useState } from "react"
import { usePathname } from "next/navigation"
import ProductTour from "@/components/tour/ProductTour"
import { useIosApp } from "@/components/app/IosDock"
import { OVERVIEW_TOUR, START_TOUR_EVENT, isTourDone, tourForPath, type Tour } from "@/lib/productTours"

const AUTO_DELAY_MS = 900
// Pages with no sidebar or a login-like flow: never interrupt them.
const QUIET = ["/workspace"]

export default function TourHost() {
  const pathname = usePathname()
  // The tours describe the web dashboard (sidebar, tabs); the phone app has none of that.
  const ios = useIosApp()
  const [tour, setTour] = useState<Tour | null>(null)
  const lastAuto = useRef<string | null>(null)
  // usePathname leaves out the app's basePath ("/dashboard"); window.location does not.
  const pathRef = useRef(pathname)
  useEffect(() => {
    pathRef.current = pathname
  }, [pathname])

  useEffect(() => {
    const start = () => setTour(tourForPath(pathRef.current ?? ""))
    window.addEventListener(START_TOUR_EVENT, start)
    return () => window.removeEventListener(START_TOUR_EVENT, start)
  }, [])

  useEffect(() => {
    if (ios || !pathname || lastAuto.current === pathname) return
    lastAuto.current = pathname
    if (QUIET.some((q) => pathname === q || pathname.startsWith(q + "/"))) return
    const timer = window.setTimeout(() => {
      // Don't stack on a dialog the page opened itself.
      if (document.querySelector('[role="dialog"]')) return
      if (!isTourDone(OVERVIEW_TOUR.key)) return setTour(OVERVIEW_TOUR)
      const t = tourForPath(pathname)
      if (t !== OVERVIEW_TOUR && !isTourDone(t.key)) setTour(t)
    }, AUTO_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [pathname, ios])

  return tour && !ios ? <ProductTour key={tour.key} tour={tour} onClose={() => setTour(null)} /> : null
}
