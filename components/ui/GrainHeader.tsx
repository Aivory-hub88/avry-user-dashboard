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

const MICRO_SPEC_BY_WORLD: Record<GrainWorld, { code: string; label: string; tag: string }> = {
  teal: { code: '[01]', label: 'AIVORY // BLUEPRINT', tag: 'ENGINE: AETHER.04' },
  harbour: { code: '[02]', label: 'DEEP DIAGNOSTIC // OPS', tag: 'DOMAINS: 04' },
  sunset: { code: '[03]', label: 'AIVORY // EXECUTION', tag: 'PHASED.PLAN' },
  aubergine: { code: '[04]', label: 'AIVORY // TEMPLATES', tag: 'CATALOG.READY' },
  lagoon: { code: '[05]', label: 'AIVORY // SYSTEM', tag: 'ONLINE' },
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
  const spec = MICRO_SPEC_BY_WORLD[world] ?? MICRO_SPEC_BY_WORLD.teal
  const isRibbon = artPath.includes('ribbons')

  return (
    <div
      className={`relative isolate overflow-hidden rounded-2xl border border-white/[0.09] bg-[#121316] text-white ${className}`}
      style={{ fontFamily: "'Manrope', -apple-system, BlinkMacSystemFont, sans-serif", ...style }}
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

      {/* Micrographic structural overlay: compartment hairlines, crosshairs, leader callouts & arc */}
      <svg
        aria-hidden="true"
        viewBox="0 0 1000 280"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-0 -z-10 h-full w-full"
      >
        <line x1="0" y1="30" x2="1000" y2="30" stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
        <line x1="0" y1="250" x2="1000" y2="250" stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
        {isRibbon ? (
          <>
            <line x1="650" y1="30" x2="650" y2="250" stroke="rgba(255,255,255,0.05)" strokeWidth="1" strokeDasharray="2 4" />
            <path d="M646 30h8M650 26v8" stroke="rgba(156,199,214,0.45)" strokeWidth="1" />
            <path d="M646 250h8M650 246v8" stroke="rgba(255,255,255,0.25)" strokeWidth="1" />
            <polyline points="650,92 688,92 706,110 742,110" fill="none" stroke="rgba(156,199,214,0.28)" strokeWidth="1" />
            <rect x="742" y="107" width="6" height="6" fill="none" stroke="rgba(156,199,214,0.6)" strokeWidth="1" />
            <path d="M 865 62 A 78 78 0 0 1 942 140" fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="1" strokeDasharray="3 4" />
            <path d="M 878 74 A 62 62 0 0 1 928 124" fill="none" stroke="rgba(156,199,214,0.28)" strokeWidth="1.2" />
            <circle cx="865" cy="140" r="2" fill="rgba(156,199,214,0.55)" />
          </>
        ) : (
          <>
            <line x1="20" y1="30" x2="20" y2="250" stroke="rgba(255,255,255,0.05)" strokeWidth="1" />
            <rect x="17" y="72" width="6" height="6" fill="none" stroke="rgba(156,199,214,0.5)" strokeWidth="1" />
            <line x1="23" y1="75" x2="42" y2="75" stroke="rgba(156,199,214,0.3)" strokeWidth="1" />
          </>
        )}
      </svg>

      {/* Top micro-telemetry strip */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 z-10 hidden h-[30px] items-center justify-between px-6 font-mono text-[9.5px] tracking-[0.15em] text-white/38 sm:flex"
      >
        <div className="flex items-center gap-2.5">
          <span className="text-[#9cc7d6]/85">{spec.code}</span>
          <span>{spec.label}</span>
        </div>
        <div className="flex items-center gap-3">
          <span>{spec.tag}</span>
          <span className="text-white/20">|</span>
          <span className="inline-flex items-center gap-1.5 text-white/55">
            <span className="h-1.5 w-1.5 bg-[#9cc7d6]" />
            ACTIVE
          </span>
        </div>
      </div>

      {/* Main header content */}
      <div className="relative z-10 pt-3 pb-3">{children}</div>

      {/* Bottom calibration & barcode/DataMatrix rail */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 z-10 hidden h-[28px] items-center justify-between px-6 font-mono text-[9px] tracking-[0.14em] text-white/30 sm:flex"
      >
        <span>ARCH.OBSIDIAN // 1:1</span>
        <div className="flex items-center gap-2.5">
          {isRibbon ? (
            <svg width="40" height="8" viewBox="0 0 44 10" className="opacity-45">
              <rect x="0" y="0" width="2" height="10" fill="white" />
              <rect x="4" y="0" width="1" height="10" fill="white" />
              <rect x="7" y="0" width="3" height="10" fill="white" />
              <rect x="12" y="0" width="1" height="10" fill="white" />
              <rect x="15" y="0" width="2" height="10" fill="white" />
              <rect x="20" y="0" width="1" height="10" fill="#9cc7d6" />
              <rect x="23" y="0" width="3" height="10" fill="white" />
              <rect x="28" y="0" width="1" height="10" fill="white" />
              <rect x="31" y="0" width="2" height="10" fill="white" />
              <rect x="35" y="0" width="1" height="10" fill="white" />
              <rect x="38" y="0" width="3" height="10" fill="white" />
              <rect x="43" y="0" width="1" height="10" fill="white" />
            </svg>
          ) : (
            <svg width="11" height="11" viewBox="0 0 14 14" className="opacity-55">
              <path d="M0 0h14v2H2v12H0z" fill="white" />
              <rect x="4" y="4" width="2" height="2" fill="white" />
              <rect x="8" y="4" width="2" height="2" fill="#9cc7d6" />
              <rect x="12" y="4" width="2" height="2" fill="white" />
              <rect x="4" y="8" width="4" height="2" fill="white" />
              <rect x="10" y="8" width="2" height="2" fill="white" />
              <rect x="4" y="12" width="2" height="2" fill="white" />
              <rect x="8" y="12" width="4" height="2" fill="white" />
            </svg>
          )}
          <span>SEC.VERIFIED</span>
        </div>
      </div>
    </div>
  )
}
