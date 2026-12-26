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
  quiet = false,
  children,
}: {
  world?: GrainWorld
  className?: string
  style?: CSSProperties
  /** Artwork only, without the decorative status labels: for a client's own report, where they read as real claims. */
  quiet?: boolean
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

      {!quiet && (<>
      {/* Compartment hairlines (crisp 1px CSS lines, never stretch) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-[30px] -z-10 hidden h-px bg-white/[0.06] sm:block"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-[28px] -z-10 hidden h-px bg-white/[0.06] sm:block"
      />

      {/* Micrographic structural overlay (fixed aspect ratio, pure white/monochrome) */}
      {isRibbon ? (
        <svg
          aria-hidden="true"
          viewBox="0 0 360 220"
          preserveAspectRatio="xMaxYMid meet"
          className="pointer-events-none absolute right-0 top-[30px] bottom-[28px] -z-10 hidden h-[calc(100%-58px)] w-auto sm:block"
        >
          <line x1="40" y1="0" x2="40" y2="220" stroke="rgba(255,255,255,0.06)" strokeWidth="1" strokeDasharray="2 4" />
          <path d="M36 0h8M40 -4v8" stroke="rgba(255,255,255,0.42)" strokeWidth="1" />
          <path d="M36 220h8M40 216v8" stroke="rgba(255,255,255,0.28)" strokeWidth="1" />
          <polyline points="40,62 78,62 96,80 132,80" fill="none" stroke="rgba(255,255,255,0.26)" strokeWidth="1" />
          <rect x="132" y="77" width="6" height="6" fill="none" stroke="rgba(255,255,255,0.65)" strokeWidth="1" />
          <path d="M 245 34 A 76 76 0 0 1 321 110" fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth="1" strokeDasharray="3 4" />
          <path d="M 258 46 A 60 60 0 0 1 308 96" fill="none" stroke="rgba(255,255,255,0.3)" strokeWidth="1.2" />
          <circle cx="245" cy="110" r="2" fill="rgba(255,255,255,0.6)" />
        </svg>
      ) : (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-5 top-[30px] bottom-[28px] -z-10 hidden w-px bg-white/[0.06] sm:block"
        >
          <span className="absolute -left-[2.5px] top-[42px] h-1.5 w-1.5 border border-white/55" />
          <span className="absolute left-[3.5px] top-[45px] h-px w-5 bg-white/30" />
        </div>
      )}

      {/* Top micro-telemetry strip */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 z-10 hidden h-[30px] items-center justify-between px-6 font-mono text-[9.5px] tracking-[0.15em] text-white/40 sm:flex"
      >
        <div className="flex items-center gap-2.5">
          <span className="text-white/85">{spec.code}</span>
          <span>{spec.label}</span>
        </div>
        <div className="flex items-center gap-3">
          <span>{spec.tag}</span>
          <span className="text-white/20">|</span>
          <span className="inline-flex items-center gap-1.5 text-white/60">
            <span className="h-1.5 w-1.5 bg-white/85" />
            ACTIVE
          </span>
        </div>
      </div>
      </>)}

      {/* Main header content */}
      <div className="relative z-10 pt-3 pb-3">{children}</div>

      {!quiet && (<>
      {/* Bottom calibration & barcode/DataMatrix rail */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 z-10 hidden h-[28px] items-center justify-between px-6 font-mono text-[9px] tracking-[0.14em] text-white/32 sm:flex"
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
              <rect x="20" y="0" width="1" height="10" fill="white" />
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
              <rect x="8" y="4" width="2" height="2" fill="white" />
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
      </>)}
    </div>
  )
}
