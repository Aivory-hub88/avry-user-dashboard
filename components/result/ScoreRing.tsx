'use client'

import { useEffect, useId, useState } from 'react'
import styles from './ScoreRing.module.css'

export interface RingDimension {
  key: string
  label: string
  score: number
}

interface ScoreRingProps {
  /** The one headline score, shown in the middle. */
  score: number
  maturityLevel: string
  /** One ring per dimension, outermost first. When absent, a single ring shows the headline score. */
  dimensions?: RingDimension[]
  isPrintMode?: boolean
  locale?: 'en' | 'id'
}

const SIZE = 280
const CENTER = SIZE / 2
const OUTER_RADIUS = 128
const RING_STEP = 15
const TICK_LEN = 9
const TICK_PITCH = 7

// One hue per dimension, each paired with a lighter end so the lit part of the ring has a sweep.
const PALETTE: [string, string][] = [
  ['#ff5d7a', '#ffa3b3'],
  ['#ffa23d', '#ffd69a'],
  ['#4fd48a', '#aef2cb'],
  ['#3fc1f5', '#a3e3ff'],
  ['#6f97ff', '#bccdff'],
  ['#b27cff', '#dfc8ff'],
]
const PRINT_GREYS = ['#2f2f2f', '#4a4a4a', '#666', '#808080', '#9a9a9a', '#b3b3b3']

const clamp = (n: number) => Math.max(0, Math.min(100, n))
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3)

/** Radial ticks, a..b (indexes), around a circle of this radius, starting at 12 o'clock. */
function ticksPath(radius: number, count: number, from: number, to: number): string {
  let d = ''
  for (let i = from; i < to; i++) {
    const ang = (i / count) * Math.PI * 2 - Math.PI / 2
    const c = Math.cos(ang), sn = Math.sin(ang)
    const r1 = radius - TICK_LEN / 2, r2 = radius + TICK_LEN / 2
    d += `M${(CENTER + r1 * c).toFixed(2)} ${(CENTER + r1 * sn).toFixed(2)}L${(CENTER + r2 * c).toFixed(2)} ${(CENTER + r2 * sn).toFixed(2)}`
  }
  return d
}

export default function ScoreRing({ score, maturityLevel, dimensions, isPrintMode, locale = 'en' }: ScoreRingProps) {
  const uid = useId().replace(/:/g, '')
  // 0 -> 1 sweep that fills the ticks; jumps straight to 1 for print and reduced motion.
  const [progress, setProgress] = useState(isPrintMode ? 1 : 0)
  useEffect(() => {
    if (isPrintMode || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setProgress(1)
      return
    }
    let raf = 0
    const start = performance.now() + 60
    const DURATION = 1300
    const tick = (now: number) => {
      const t = Math.max(0, Math.min(1, (now - start) / DURATION))
      setProgress(t)
      if (t < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [isPrintMode])

  const composite = clamp(score)
  const rings: RingDimension[] = dimensions && dimensions.length > 0
    ? dimensions
    : [{ key: 'composite', label: '', score: composite }]

  const aria = locale === 'id'
    ? `Skor: ${composite} dari 100, kematangan ${maturityLevel}`
    : `Score: ${composite} out of 100, ${maturityLevel} maturity`

  const chipWidth = Math.max(64, maturityLevel.length * 7.4 + 24)

  return (
    <div className={styles.container}>
      <svg viewBox={`0 0 ${SIZE} ${SIZE}`} width={SIZE} height={SIZE} className={styles.svg} role="img" aria-label={aria}>
        {!isPrintMode && (
          <defs>
            {rings.map((r, i) => {
              const [a, b] = PALETTE[i % PALETTE.length]
              const radius = OUTER_RADIUS - i * RING_STEP
              return (
                <linearGradient key={r.key} id={`${uid}-g${i}`} gradientUnits="userSpaceOnUse" x1={CENTER - radius} y1={CENTER - radius} x2={CENTER + radius} y2={CENTER + radius}>
                  <stop offset="0%" stopColor={a} />
                  <stop offset="100%" stopColor={b} />
                </linearGradient>
              )
            })}
          </defs>
        )}
        {rings.map((r, i) => {
          const radius = OUTER_RADIUS - i * RING_STEP
          const count = Math.round((2 * Math.PI * radius) / TICK_PITCH)
          const lit = Math.round((clamp(r.score) / 100) * count * easeOut(progress))
          const [color] = PALETTE[i % PALETTE.length]
          return (
            <g key={r.key}>
              <path className={styles.tickOff} d={ticksPath(radius, count, lit, count)} stroke={isPrintMode ? '#e2e2e2' : undefined} />
              {lit > 0 && (
                <path
                  className={styles.tickOn}
                  d={ticksPath(radius, count, 0, lit)}
                  stroke={isPrintMode ? PRINT_GREYS[i % PRINT_GREYS.length] : `url(#${uid}-g${i})`}
                  style={isPrintMode ? undefined : { filter: `drop-shadow(0 0 4px ${color}80)` }}
                />
              )}
            </g>
          )
        })}
        <text className={styles.centerScore} x={CENTER} y={CENTER - 7} fill={isPrintMode ? '#3d3d3d' : undefined}>
          {composite}
        </text>
        <rect
          x={CENTER - chipWidth / 2}
          y={CENTER + 12}
          width={chipWidth}
          height={22}
          rx={11}
          className={styles.chip}
          fill={isPrintMode ? '#ececec' : undefined}
        />
        <text className={styles.centerMaturity} x={CENTER} y={CENTER + 23.5} fill={isPrintMode ? '#3d3d3d' : undefined}>
          {maturityLevel}
        </text>
      </svg>

      {dimensions && dimensions.length > 0 && (
        <ul className={styles.legend}>
          {dimensions.map((d, i) => (
            <li key={d.key} className={styles.legendItem}>
              <span
                className={styles.legendDot}
                style={isPrintMode ? { background: PRINT_GREYS[i % PRINT_GREYS.length] } : { background: PALETTE[i % PALETTE.length][0], boxShadow: `0 0 8px ${PALETTE[i % PALETTE.length][0]}99` }}
              />
              <span className={styles.legendLabel}>{d.label}</span>
              <span className={styles.legendScore}>{Math.round(clamp(d.score))}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
