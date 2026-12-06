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

const SIZE = 240
const CENTER = SIZE / 2
const OUTER_RADIUS = 108
const GAP = 13
const STROKE = 9

// One hue per dimension, each paired with a lighter tip so the arc has a lit end.
const PALETTE: [string, string][] = [
  ['#ff5d7a', '#ff9fb0'],
  ['#ffa23d', '#ffd08a'],
  ['#4fd48a', '#a6f0c6'],
  ['#3fc1f5', '#9ae0ff'],
  ['#6f97ff', '#b4c8ff'],
  ['#b27cff', '#dcc2ff'],
]
const PRINT_GREYS = ['#2f2f2f', '#4a4a4a', '#666', '#808080', '#9a9a9a', '#b3b3b3']

const clamp = (n: number) => Math.max(0, Math.min(100, n))

export default function ScoreRing({ score, maturityLevel, dimensions, isPrintMode, locale = 'en' }: ScoreRingProps) {
  const uid = useId().replace(/:/g, '')
  const [animated, setAnimated] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setAnimated(true), 50)
    return () => clearTimeout(t)
  }, [])

  const composite = clamp(score)
  const rings: RingDimension[] = dimensions && dimensions.length > 0
    ? dimensions
    : [{ key: 'composite', label: '', score: composite }]

  const aria = locale === 'id'
    ? `Skor: ${composite} dari 100, kematangan ${maturityLevel}`
    : `Score: ${composite} out of 100, ${maturityLevel} maturity`

  return (
    <div className={styles.container}>
      <svg viewBox={`0 0 ${SIZE} ${SIZE}`} width={SIZE} height={SIZE} className={styles.svg} role="img" aria-label={aria}>
        {!isPrintMode && (
          <defs>
            {rings.map((r, i) => {
              const [a, b] = PALETTE[i % PALETTE.length]
              return (
                <linearGradient key={r.key} id={`${uid}-g${i}`} x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor={a} />
                  <stop offset="100%" stopColor={b} />
                </linearGradient>
              )
            })}
          </defs>
        )}
        {rings.map((r, i) => {
          const radius = OUTER_RADIUS - i * GAP
          const circumference = 2 * Math.PI * radius
          const value = clamp(r.score)
          const arc = animated ? (value / 100) * circumference : 0
          const [color] = PALETTE[i % PALETTE.length]
          return (
            <g key={r.key}>
              <circle
                className={styles.track}
                cx={CENTER}
                cy={CENTER}
                r={radius}
                strokeWidth={STROKE}
                stroke={isPrintMode ? '#e6e6e6' : undefined}
              />
              {value > 0 && (
                <circle
                  className={styles.arc}
                  cx={CENTER}
                  cy={CENTER}
                  r={radius}
                  strokeWidth={STROKE}
                  strokeDasharray={`${arc} ${circumference}`}
                  transform={`rotate(-90 ${CENTER} ${CENTER})`}
                  stroke={isPrintMode ? PRINT_GREYS[i % PRINT_GREYS.length] : `url(#${uid}-g${i})`}
                  style={{
                    transitionDelay: `${i * 90}ms`,
                    ...(isPrintMode ? {} : { filter: `drop-shadow(0 0 5px ${color}66)` }),
                  }}
                />
              )}
            </g>
          )
        })}
        <text className={styles.centerScore} x={CENTER} y={CENTER - 4} fill={isPrintMode ? '#3d3d3d' : undefined}>
          {composite}
        </text>
        <text className={styles.centerMaturity} x={CENTER} y={CENTER + 20} fill={isPrintMode ? '#5c5c5c' : undefined}>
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
