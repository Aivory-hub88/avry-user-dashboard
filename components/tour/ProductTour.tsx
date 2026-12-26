"use client"

/**
 * Spotlight tour used by every product (see lib/productTours). Same look and
 * behaviour as the workspace tour: outlines the step's target and shows a card
 * under it, centred when the target is missing. Arrow keys and Escape work.
 */
import { useCallback, useEffect, useLayoutEffect, useState } from "react"
import { markTourDone, type Tour } from "@/lib/productTours"


type Box = { top: number; left: number; width: number; height: number }
const CARD_W = 300
const GAP = 22

export default function ProductTour({ tour, onClose }: { tour: Tour; onClose: () => void }) {
  const STEPS = tour.steps
  const [i, setI] = useState(0)
  const [box, setBox] = useState<Box | null>(null)
  const step = STEPS[i]

  const measure = useCallback(() => {
    const el = step.target ? document.querySelector<HTMLElement>(step.target) : null
    if (!el) return setBox(null)
    const r = el.getBoundingClientRect()
    setBox((b) => (b && b.top === r.top && b.left === r.left && b.width === r.width && b.height === r.height ? b : { top: r.top, left: r.left, width: r.width, height: r.height }))
  }, [step.target])

  useLayoutEffect(() => {
    (step.target ? document.querySelector<HTMLElement>(step.target) : null)?.scrollIntoView({ block: "nearest" })
    // Reading layout from the DOM is what a layout effect is for.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    measure()
  }, [measure, step.target])

  useEffect(() => {
    window.addEventListener("resize", measure)
    window.addEventListener("scroll", measure, true)
    // The tour opens while the page is still settling (sidebar width, rooms
    // rendering, banners above the list), which moves the target without a
    // window resize. Follow size changes of the target and the page, and poll
    // each frame for the first moments to catch pure position shifts.
    // The target and a few ancestors: content added above the target, or the
    // sidebar changing width, resizes one of them even when the target keeps its size.
    const ro = new ResizeObserver(() => measure())
    let node: Element | null = step.target ? document.querySelector<HTMLElement>(step.target) : null
    for (let i = 0; node && node !== document.body && i < 4; i++, node = node.parentElement) ro.observe(node)
    let frame = 0
    const until = performance.now() + 1500
    const tick = () => {
      measure()
      if (performance.now() < until) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => {
      window.removeEventListener("resize", measure)
      window.removeEventListener("scroll", measure, true)
      ro.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [measure, step.target])

  const finish = useCallback(() => {
    markTourDone(tour.key)
    onClose()
  }, [onClose, tour.key])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish()
      if (e.key === "ArrowRight") setI((n) => Math.min(n + 1, STEPS.length - 1))
      if (e.key === "ArrowLeft") setI((n) => Math.max(n - 1, 0))
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [finish, STEPS.length])

  const vw = typeof window === "undefined" ? 1024 : window.innerWidth
  const vh = typeof window === "undefined" ? 768 : window.innerHeight
  const cardW = Math.min(CARD_W, vw - 32)
  const CARD_H = 190
  // Under the target when there's room, otherwise above it; centred when the target is missing.
  const below = box ? box.top + box.height + GAP + 180 < vh || box.top < 200 : true
  // A target that fills most of the screen height (a column, a whole page area).
  const tall = !!box && box.height > vh * 0.6
  // Tall but narrow: put the card beside it instead of on top of it.
  const side: "right" | "left" | null =
    box && tall
      ? box.left + box.width + GAP + cardW + 16 <= vw
        ? "right"
        : box.left - GAP - cardW - 16 >= 0
        ? "left"
        : null
      : null
  const visTop = box ? Math.max(box.top, 0) : 0
  const visBottom = box ? Math.min(box.top + box.height, vh) : 0
  const centerY = (visTop + visBottom) / 2
  const sideTop = Math.max(16, Math.min(centerY - CARD_H / 2, vh - CARD_H - 16))
  const cardStyle =
    box && side
      ? { width: cardW, top: sideTop, left: side === "right" ? box.left + box.width + GAP : box.left - GAP - cardW }
      : tall && box
      ? { width: cardW, left: Math.max(16, Math.min(box.left + box.width / 2 - cardW / 2, vw - cardW - 16)), top: Math.max(box.top, 0) + Math.min(box.height, vh) / 3 }
      : box
      ? {
          width: cardW,
          left: Math.max(16, Math.min(box.left + box.width / 2 - cardW / 2, vw - cardW - 16)),
          ...(below ? { top: Math.min(box.top + box.height + GAP, vh - 200) } : { bottom: vh - box.top + GAP }),
        }
      : { width: cardW, left: (vw - cardW) / 2, top: vh / 3 }

  // Pointer: a bright arrow on the card edge that faces the target, aimed at the
  // target's centre. Not drawn when there is no target or the card sits inside a
  // very tall one.
  const cardLeft = typeof cardStyle.left === "number" ? cardStyle.left : 0
  const arrowX = box ? Math.max(22, Math.min(box.left + box.width / 2 - cardLeft, cardW - 22)) : 0
  const arrowY = Math.max(22, Math.min(centerY - sideTop, CARD_H - 22))
  const dir: "up" | "down" | "left" | "right" | null = !box
    ? null
    : side === "right"
    ? "left"
    : side === "left"
    ? "right"
    : tall
    ? null
    : below
    ? "up"
    : "down"

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={`Tour step ${i + 1} of ${STEPS.length}: ${step.title}`}>
      <style>{`
        @keyframes tour-pulse { 0% { transform: scale(1); opacity: .9 } 100% { transform: scale(1.07); opacity: 0 } }
        @keyframes tour-nudge-up { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-4px) } }
        @keyframes tour-nudge-down { 0%,100% { transform: translateY(0) } 50% { transform: translateY(4px) } }
        @keyframes tour-nudge-left { 0%,100% { transform: translateX(0) } 50% { transform: translateX(-4px) } }
        @keyframes tour-nudge-right { 0%,100% { transform: translateX(0) } 50% { transform: translateX(4px) } }
        .tour-pulse { animation: tour-pulse 1.5s ease-out infinite }
        .tour-nudge-up { animation: tour-nudge-up 1.1s ease-in-out infinite }
        .tour-nudge-down { animation: tour-nudge-down 1.1s ease-in-out infinite }
        .tour-nudge-left { animation: tour-nudge-left 1.1s ease-in-out infinite }
        .tour-nudge-right { animation: tour-nudge-right 1.1s ease-in-out infinite }
        @media (prefers-reduced-motion: reduce) { .tour-pulse, .tour-nudge-up, .tour-nudge-down, .tour-nudge-left, .tour-nudge-right { animation: none } }
      `}</style>
      <div className="absolute inset-0" onClick={finish} aria-hidden />
      {box ? (
        <>
        <div
          aria-hidden
          className="pointer-events-none absolute rounded-xl transition-all duration-200 ease-out"
          style={{ top: box.top - 4, left: box.left - 4, width: box.width + 8, height: box.height + 8, boxShadow: "0 0 0 2px #ffb84d, 0 0 18px 2px #ffb84d, 0 0 0 9999px rgba(0,0,0,0.6)" }}
        />
        <div
          aria-hidden
          className="tour-pulse pointer-events-none absolute rounded-xl border-2 transition-all duration-200 ease-out"
          style={{ top: box.top - 4, left: box.left - 4, width: box.width + 8, height: box.height + 8, borderColor: "#ffb84d" }}
        />
        </>
      ) : (
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-black/55" />
      )}
      <div className="glass-pop absolute rounded-2xl border border-white/10 bg-[#202024] p-4 shadow-2xl transition-[top,left,bottom] duration-200 ease-out" style={cardStyle}>
        {dir && (
          <span
            aria-hidden
            className="pointer-events-none absolute transition-[left,top] duration-200 ease-out"
            style={
              dir === "up" ? { left: arrowX - 11, top: -15 }
              : dir === "down" ? { left: arrowX - 11, bottom: -15 }
              : dir === "left" ? { top: arrowY - 11, left: -15 }
              : { top: arrowY - 11, right: -15 }
            }
          >
            <span className={`tour-nudge-${dir} block`}>
              <svg
                width="22"
                height="16"
                viewBox="0 0 22 16"
                style={{
                  filter: "drop-shadow(0 0 8px #ffb84d)",
                  transform: dir === "up" ? "none" : dir === "down" ? "rotate(180deg)" : dir === "left" ? "rotate(-90deg)" : "rotate(90deg)",
                  transformOrigin: "center",
                  margin: dir === "left" || dir === "right" ? "-3px 3px" : 0,
                }}
              >
                <path d="M11 1.5 20.5 15H1.5L11 1.5Z" fill="#ffb84d" stroke="#fff" strokeWidth="1.5" strokeLinejoin="round" />
              </svg>
            </span>
          </span>
        )}
        <div className="text-[11px] text-white/45">
          {i + 1} of {STEPS.length}
        </div>
        <div className="mt-1 text-[14px] font-medium text-white">{step.title}</div>
        <div className="mt-1.5 text-[12px] leading-relaxed text-white/60">{step.body}</div>
        <div className="mt-4 flex items-center justify-between gap-2">
          <button type="button" onClick={finish} className="text-[12px] text-white/45 hover:text-white/80">
            Skip
          </button>
          <div className="flex items-center gap-1.5">
            {i > 0 && (
              <button type="button" onClick={() => setI(i - 1)} className="rounded-full px-3 py-1.5 text-[12px] text-white/65 hover:bg-white/[0.06]">
                Back
              </button>
            )}
            <button
              type="button"
              autoFocus
              onClick={() => (i === STEPS.length - 1 ? finish() : setI(i + 1))}
              className="rounded-full bg-[#48484f] px-3.5 py-1.5 text-[12px] font-medium text-zinc-100 transition-transform duration-150 hover:bg-[#55555d] active:scale-[0.97]"
            >
              {i === STEPS.length - 1 ? "Done" : "Next"}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
