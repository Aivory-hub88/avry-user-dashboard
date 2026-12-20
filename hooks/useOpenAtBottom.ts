"use client"

import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from "react"

/**
 * One rule for every screen that shows a thread (Console, Rooms): a conversation opens on its last
 * message and stays there while the screen settles. Only a finger or the wheel on the thread may let
 * go of the bottom; anything the system or the page does (keyboard, composer, images, a list that
 * is rebuilt) is followed.
 *
 * Why the old per-screen copies failed on the phone: they jumped once, in an animation frame, and
 * then watched the container's *size*. Tapping an agent in the grid rebuilds the message list a
 * moment after the jump (the container keeps its size, its children are replaced), so the scroll
 * position fell back to 0 and nothing ever moved it again. This hook therefore pins
 *  - before the first paint (layout effect), so there is no frame at the top,
 *  - on every change inside the thread (MutationObserver) and every size change (ResizeObserver),
 *  - and each frame for a short settle window after opening, for anything that lays out late.
 */

/** Distance from the bottom, in px, under which the reader still counts as "at the bottom". */
export const NEAR_BOTTOM_PX = 120
/** How long after opening a thread every frame re-pins it. */
export const SETTLE_MS = 1500
/** A gesture and its momentum: scrolls this soon after a touch/wheel are the reader's. */
export const GESTURE_MS = 1500

type Geometry = { scrollHeight: number; scrollTop: number; clientHeight: number }

export function distanceFromBottom(g: Geometry): number {
  return g.scrollHeight - g.scrollTop - g.clientHeight
}

export function isNearBottom(g: Geometry, slack = NEAR_BOTTOM_PX): boolean {
  return distanceFromBottom(g) < slack
}

/**
 * Whether a scroll event should change the "stay at the bottom" decision. Our own pin
 * (`scrollTop` still where we left it) and scrolls the system makes without a finger on the thread
 * never do; a reader's scroll does, and it sticks only while they are near the bottom.
 */
export function nextStick(
  prev: boolean,
  g: Geometry,
  autoTop: number | null,
  lastGestureAt: number,
  now: number,
): boolean {
  if (autoTop !== null && Math.abs(g.scrollTop - autoTop) < 1) return prev
  if (now - lastGestureAt > GESTURE_MS) return prev
  return isNearBottom(g)
}

export function useOpenAtBottom(
  ref: RefObject<HTMLElement | null>,
  /** Identity of the open thread; opening another one (or the same one again) re-pins. */
  key: string | number | null | undefined,
  /** False while the thread is not on screen (the container does not exist yet). */
  enabled = true,
) {
  const stick = useRef(true)
  const autoTop = useRef<number | null>(null)
  const lastGesture = useRef(0)
  const settleUntil = useRef(0)

  const pin = useCallback(() => {
    const el = ref.current
    if (!el) return
    el.scrollTop = el.scrollHeight
    autoTop.current = el.scrollTop
  }, [ref])

  /** Back to the bottom and following again, e.g. after the person sends a message. */
  const resume = useCallback(() => {
    stick.current = true
    pin()
  }, [pin])

  // Opening: pin before paint, then every frame for the settle window.
  useLayoutEffect(() => {
    if (!enabled) return
    stick.current = true
    lastGesture.current = 0
    pin()
    settleUntil.current = Date.now() + SETTLE_MS
    let raf = 0
    const tick = () => {
      if (Date.now() > settleUntil.current) return
      const el = ref.current
      if (el && stick.current && distanceFromBottom(el) > 1) pin()
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [enabled, key, pin, ref])

  // Following: the thread changes under us (messages, images, a rebuilt list, the keyboard).
  useLayoutEffect(() => {
    const el = ref.current
    if (!enabled || !el) return
    const follow = () => {
      if (stick.current) pin()
    }
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(follow) : null
    const watchSizes = () => {
      if (!ro) return
      ro.disconnect()
      ro.observe(el)
      for (const child of Array.from(el.children)) ro.observe(child)
    }
    watchSizes()
    const mo = new MutationObserver(() => {
      watchSizes()
      follow()
    })
    mo.observe(el, { childList: true, subtree: true, characterData: true })
    const vv = window.visualViewport
    vv?.addEventListener("resize", follow)

    const mark = () => {
      lastGesture.current = Date.now()
      // A finger on the thread ends the settle window: the reader is in charge now.
      settleUntil.current = 0
    }
    const onScroll = () => {
      stick.current = nextStick(stick.current, el, autoTop.current, lastGesture.current, Date.now())
    }
    el.addEventListener("touchstart", mark, { passive: true })
    el.addEventListener("touchmove", mark, { passive: true })
    el.addEventListener("wheel", mark, { passive: true })
    el.addEventListener("scroll", onScroll, { passive: true })
    return () => {
      ro?.disconnect()
      mo.disconnect()
      vv?.removeEventListener("resize", follow)
      el.removeEventListener("touchstart", mark)
      el.removeEventListener("touchmove", mark)
      el.removeEventListener("wheel", mark)
      el.removeEventListener("scroll", onScroll)
    }
  }, [enabled, key, pin, ref])

  // Coming back to the app: the thread rests on its last message again.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        stick.current = true
        settleUntil.current = Date.now() + SETTLE_MS
        pin()
      }
    }
    document.addEventListener("visibilitychange", onVisible)
    return () => document.removeEventListener("visibilitychange", onVisible)
  }, [pin])

  return { stick, pin, resume }
}
