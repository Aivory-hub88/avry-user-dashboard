'use client'

import type { CSSProperties, ReactNode } from 'react'
import { asset } from '@/lib/asset'
import type { BokehScene } from '@/components/ui/BokehGradient'

const ramp = (colors: readonly [string, string, string, string, string, string], seed: number, scale: number, exposure: number): BokehScene => ({
  colors: [...colors] as BokehScene['colors'],
  mode: 'field',
  scale,
  seed,
  light: 0.1,
  shadow: 0.1,
  exposure,
})

export type GrainWorld = 'teal' | 'sunset' | 'lagoon' | 'harbour' | 'aubergine'

export const GRAIN_HEADER_WORLDS: Record<GrainWorld, BokehScene> = {
  teal: ramp(['#06252d', '#0a3a46', '#12566a', '#217a86', '#3b9a98', '#d6a15c'], 6.2, 0.3, 0.9),
  sunset: ramp(['#0e1f5c', '#22388e', '#5a3fa4', '#9e4a98', '#d0626e', '#ee9560'], 3.3, 0.3, 0.88),
  lagoon: ramp(['#06303a', '#0f5360', '#2a8088', '#b9885a', '#e0705f', '#f09a6a'], 4.1, 0.3, 0.84),
  harbour: ramp(['#0b1a4c', '#173f8e', '#1f7f94', '#2f9e7a', '#7fb06a', '#d2b45a'], 3.2, 0.3, 0.84),
  aubergine: ramp(['#22103a', '#4a2a78', '#8a4690', '#c25a82', '#e57a6a', '#f0a070'], 1.9, 0.3, 0.84),
}

export const ON_GRAIN_INK = '#18181b'

const OBSIDIAN_ART_BY_WORLD: Record<GrainWorld, string> = {
  teal: '/images/obsidian-ribbons.jpg',
  harbour: '/images/obsidian-ribbons.jpg',
  sunset: '/images/obsidian-monolith.jpg',
  aubergine: '/images/obsidian-monolith.jpg',
  lagoon: '/images/obsidian-monolith.jpg',
}

export default function GrainHeader({
  world = 'teal',
  className = '',
  style,
  children,
}: {
  world?: GrainWorld
  className?: string
  style?: CSSProperties
  children: ReactNode
}) {
  const artPath = OBSIDIAN_ART_BY_WORLD[world] ?? '/images/obsidian-ribbons.jpg'

  return (
    <div
      className={`relative isolate overflow-hidden rounded-2xl border border-white/[0.09] bg-[#121316] text-white ${className}`}
      style={{ fontFamily: "var(--font-manrope), -apple-system, BlinkMacSystemFont, sans-serif", ...style }}
    >
      {/* 3D Obsidian Studio Glass artwork */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={asset(artPath)}
        alt=""
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-20 h-full w-full object-cover object-right opacity-85"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 bg-gradient-to-r from-[#121316] via-[#121316]/82 to-transparent"
      />

      {/* Main header content */}
      <div className="relative z-10 pt-3 pb-3">{children}</div>
    </div>
  )
}
