/**
 * Geometry and colours of the readiness score ring, shared by the result page
 * (components/result/ScoreRing.tsx) and the PDF report so both draw the same ring.
 */
export const RING = { size: 280, outerRadius: 128, step: 13, tickLength: 8, tickPitch: 7, tickWidth: 2.6 } as const

/** One hue per dimension, outermost first, each paired with a lighter end so the lit part of the ring has a sweep. */
export const RING_PALETTE: [string, string][] = [
  ['#ff5d7a', '#ffa3b3'],
  ['#ffa23d', '#ffd69a'],
  ['#4fd48a', '#aef2cb'],
  ['#3fc1f5', '#a3e3ff'],
  ['#6f97ff', '#bccdff'],
  ['#b27cff', '#dfc8ff'],
]
