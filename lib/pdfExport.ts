/**
 * Fonts, covers, page size and the Aether mark for the PDF reports. The layout
 * of the pages between the covers is in lib/pdfReport.ts.
 * Falls back to Helvetica when a font cannot be embedded.
 */

import jsPDF from 'jspdf'
import { asset } from '@/lib/asset'
import { COVER_FRONT_BG, COVER_BACK_BG, COVER_WORDMARK_TRIM, COVER_WORDMARK_TRIM_SIZE, COVER_BACK_LOCKUP, COVER_BACK_LOCKUP_SIZE, COVER_STRIP_RIGHTS, COVER_STRIP_RIGHTS_SIZE, COVER_STRIP_LABS, COVER_STRIP_LABS_SIZE, AETHER_WHITE, AETHER_DARK, AETHER_SIZE } from '@/lib/pdfAssets'

// ── Inner-page palette ─────────────────────────────────────────────────────────
export const INK       = '#0a1a0f'   // primary text, display values

// ── Layout ─────────────────────────────────────────────────────────────────────
export const PAGE_W = 210
export const PAGE_H = 297
export const ML = 18
export const MR = 18
export const CW = PAGE_W - ML - MR

// ── Font helpers ───────────────────────────────────────────────────────────────
// Manrope is embedded from public/fonts by loadManrope() below;
// helvetica is the fallback when that fails. Never call setFont with a literal
// family or with 'italic' on Manrope — use F()/FB().
let FONT_LOADED = false
export const F  = () => FONT_LOADED ? 'Manrope' : 'helvetica'
export const FB = () => FONT_LOADED ? 'Manrope' : 'helvetica'

/** Geist Mono, for the small labels of the reports. Loaded on demand; falls back to Manrope. */
let MONO_LOADED = false
/** These files hold Latin only and are about 37 KB each. */
const GEIST_MONO_MIN_BYTES = 36000
export const FM = () => MONO_LOADED ? 'GeistMono' : F()

export async function loadGeistMono(pdf: jsPDF): Promise<void> {
  try {
    const [medium, bold] = await Promise.all([
      fetchAsBase64(asset(`/fonts/GeistMono-Medium.ttf?v=${FONT_ASSET_VERSION}`), GEIST_MONO_MIN_BYTES),
      fetchAsBase64(asset(`/fonts/GeistMono-Bold.ttf?v=${FONT_ASSET_VERSION}`), GEIST_MONO_MIN_BYTES),
    ])
    MONO_LOADED = !!(medium && bold)
    if (!medium || !bold) return
    pdf.addFileToVFS('GeistMono-Medium.ttf', medium)
    pdf.addFont('GeistMono-Medium.ttf', 'GeistMono', 'normal')
    pdf.addFileToVFS('GeistMono-Bold.ttf', bold)
    pdf.addFont('GeistMono-Bold.ttf', 'GeistMono', 'bold')
    disableFontSubsetting(pdf, 'GeistMono', ['normal', 'bold'])
  } catch {
    MONO_LOADED = false
  }
}

// Front-cover typeface (2026-10 cover): Akkurat Light for the title, company
// and date; Akkurat Regular for the small URL/tagline. Loaded on demand by
// loadAkkurat(); falls back to Manrope (then Helvetica) if the files fail.
let AKKURAT_LIGHT_LOADED = false
let AKKURAT_REGULAR_LOADED = false
export const AKL = () => AKKURAT_LIGHT_LOADED ? 'AkkuratLight' : F()
export const AKR = () => AKKURAT_REGULAR_LOADED ? 'Akkurat' : F()

// ── Utility functions ──────────────────────────────────────────────────────────
export function hexToRgb(hex: string): [number, number, number] {
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)]
}

export function setC(pdf: jsPDF, hex: string, t: 'fill' | 'text' | 'draw' = 'fill') {
  const [r, g, b] = hexToRgb(hex)
  if (t === 'fill') pdf.setFillColor(r, g, b)
  else if (t === 'text') pdf.setTextColor(r, g, b)
  else pdf.setDrawColor(r, g, b)
}

type Locale = 'en' | 'id'

// ── Font loader — embeds the real Manrope TTFs (public/fonts) into the
// jsPDF document so rendered text is actually Manrope, not Helvetica.
// Falls back to Helvetica (FONT_LOADED stays false) if any fetch fails —
// asset() is required here because these are plain fetch() calls, which,
// unlike next/image or next/link, do NOT get the Next.js basePath ("/dashboard")
// auto-prepended. Without it these 404 in production (see cover image bug).
//
// HARDENING (2026-08-26, after a field report of garbled/overlapping glyphs in
// a customer PDF that could not be reproduced from the same code + data):
//  1. Every fetched TTF is validated (TrueType/OTTO magic bytes + minimum
//     size) BEFORE embedding — a truncated or HTML-error-page response can
//     never reach jsPDF's font parser, which would silently produce a
//     corrupt embedded font (exactly the garbled-glyph class).
//  2. Font URLs carry a version query (?v=FONT_ASSET_VERSION) so a stale
//     cached copy from a previous deploy can never be served after the font
//     files change.
//  3. jsPDF's TTF SUBSETTING is disabled (subset.encode patched to return the
//     full original font). The subsetter rewrites glyph tables and glyph IDs
//     — the one component that has historically produced environment-
//     dependent glyph corruption on long/multi-page documents. Full fonts
//     cost ~350KB extra PDF size; correct glyphs are worth it.
const FONT_ASSET_VERSION = '20260826'

/** TrueType magic: 0x00010000, 'OTTO', 'true', or 'ttcf', and at least `minBytes` long. */
function isValidTtf(buf: ArrayBuffer, minBytes: number): boolean {
  if (buf.byteLength < minBytes) return false
  const b = new Uint8Array(buf, 0, 4)
  const magic = String.fromCharCode(b[0], b[1], b[2], b[3])
  return b[0] === 0x00 && b[1] === 0x01 && b[2] === 0x00 && b[3] === 0x00
    || magic === 'OTTO' || magic === 'true' || magic === 'ttcf'
}

async function fetchAsBase64(url: string, minBytes = 65536): Promise<string | null> {
  try {
    const r = await fetch(url)
    if (!r.ok) return null
    const buf = await r.arrayBuffer()
    if (!isValidTtf(buf, minBytes)) return null
    const bytes = new Uint8Array(buf)
    let binary = ''
    const chunk = 0x8000
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
    }
    return btoa(binary)
  } catch {
    return null
  }
}

/**
 * Embeds the FULL original font instead of jsPDF's glyph-table-rewriting
 * subset. Content streams, /W widths and ToUnicode all reference ORIGINAL
 * glyph IDs, so the untouched original font is always self-consistent.
 * No-op when the font entry/metadata shape ever changes upstream.
 */
function disableFontSubsetting(pdf: jsPDF, fontName: string, styles: string[]): void {
  for (const style of styles) {
    try {
      const entry = (pdf as any).getFont(fontName, style)
      const metadata = entry?.metadata
      if (metadata?.subset?.encode && metadata?.rawData) {
        const full = metadata.rawData
        metadata.subset.encode = () => full
      }
    } catch { /* font not registered — nothing to harden */ }
  }
}

export async function loadManrope(pdf: jsPDF): Promise<void> {
  try {
    const [regular, bold] = await Promise.all([
      fetchAsBase64(asset(`/fonts/Manrope-Regular.ttf?v=${FONT_ASSET_VERSION}`)),
      fetchAsBase64(asset(`/fonts/Manrope-Bold.ttf?v=${FONT_ASSET_VERSION}`)),
    ])

    if (regular) {
      pdf.addFileToVFS('Manrope-Regular.ttf', regular)
      pdf.addFont('Manrope-Regular.ttf', 'Manrope', 'normal')
    }
    if (bold) {
      pdf.addFileToVFS('Manrope-Bold.ttf', bold)
      pdf.addFont('Manrope-Bold.ttf', 'Manrope', 'bold')
    }
    FONT_LOADED = !!(regular && bold)
    if (FONT_LOADED) disableFontSubsetting(pdf, 'Manrope', ['normal', 'bold'])
  } catch {
    FONT_LOADED = false
  }
}

/** Embeds Akkurat Light/Regular (public/fonts) for the front cover. Same
 *  validation + full-font (no subsetting) treatment as loadManrope. */
export async function loadAkkurat(pdf: jsPDF): Promise<void> {
  const [light, regular] = await Promise.all([
    fetchAsBase64(asset(`/fonts/Akkurat-Light.ttf?v=${AKKURAT_ASSET_VERSION}`)),
    fetchAsBase64(asset(`/fonts/Akkurat-Regular.ttf?v=${AKKURAT_ASSET_VERSION}`)),
  ])
  AKKURAT_LIGHT_LOADED = false
  AKKURAT_REGULAR_LOADED = false
  try {
    if (light) {
      pdf.addFileToVFS('Akkurat-Light.ttf', light)
      pdf.addFont('Akkurat-Light.ttf', 'AkkuratLight', 'normal')
      AKKURAT_LIGHT_LOADED = true
      disableFontSubsetting(pdf, 'AkkuratLight', ['normal'])
    }
    if (regular) {
      pdf.addFileToVFS('Akkurat-Regular.ttf', regular)
      pdf.addFont('Akkurat-Regular.ttf', 'Akkurat', 'normal')
      AKKURAT_REGULAR_LOADED = true
      disableFontSubsetting(pdf, 'Akkurat', ['normal'])
    }
  } catch {
    // Keep whatever registered; the AKL()/AKR() helpers fall back to Manrope.
  }
}
const AKKURAT_ASSET_VERSION = '20261010'

/** Akkurat ships Latin-1 only — anything outside it (e.g. CJK or Arabic
 *  company names) is drawn in Manrope instead of rendering blank. */
function akkuratCovers(text: string): boolean {
  return /^[\u0020-\u007E\u00A0-\u00FF\u2013\u2014\u2019]*$/.test(text)
}

/** "Powered by [Aivory Aether]" line: white mark on the dark letter page, dark mark on the light closing page. */
export function drawPoweredByAether(pdf: jsPDF, x: number, y: number, tone: 'white' | 'dark', locale: Locale) {
  setC(pdf, tone === 'white' ? '#8fb87f' : '#6b7a80', 'text')
  pdf.setFont(F(), 'normal')
  pdf.setFontSize(7.5)
  const label = locale === 'id' ? 'DIDUKUNG OLEH' : 'POWERED BY'
  pdf.text(label, x, y, { charSpace: 0.4 })
  const lw = pdf.getTextWidth(label) + label.length * 0.4 + 3
  const w = 30
  const h = w * (AETHER_SIZE[1] / AETHER_SIZE[0])
  pdf.addImage(tone === 'white' ? AETHER_WHITE : AETHER_DARK, 'PNG', x + lw, y - h + 0.6, w, h, undefined, 'FAST')
}

// ══════════════════════════════════════════════════════════════════════════════
//  COVER & BACK COVER
// ══════════════════════════════════════════════════════════════════════════════

export async function applyPremiumCovers(
  pdf: jsPDF,
  type: 'front' | 'back',
  title: string = '',
  meta?: { company?: string; date?: string; reportId?: string },
  locale: Locale = 'en',
) {
  // 2026-10 cover (design: frontend-nextjs/public/images/"Document Report
  // Cover "). Positions below are measured from the design mockup in mm on
  // A4 (210 × 297). Every graphic is an inline base64 image (lib/pdfAssets.ts)
  // placed by its trimmed size, so nothing depends on a runtime fetch except
  // the Akkurat font, which falls back to Manrope.
  const CML = 11
  const WHITE = '#ffffff'

  pdf.addImage(type === 'front' ? COVER_FRONT_BG : COVER_BACK_BG, 'JPEG', 0, 0, PAGE_W, PAGE_H, undefined, 'FAST')

  if (type === 'back') {
    // Centred AIVORY | TECH LAB lockup with the micro row beneath it.
    const w = 83
    const h = w * (COVER_BACK_LOCKUP_SIZE[1] / COVER_BACK_LOCKUP_SIZE[0])
    pdf.addImage(COVER_BACK_LOCKUP, 'PNG', PAGE_W / 2 - w / 2, 141.9, w, h, undefined, 'FAST')
    return
  }

  await loadAkkurat(pdf)

  // ── Top bar ──
  setC(pdf, WHITE, 'text')
  pdf.setFont(AKR(), 'normal')
  pdf.setFontSize(8)
  pdf.text('www.aivory.uk', CML, 12.2)

  const rw = 19
  const rh = rw * (COVER_STRIP_RIGHTS_SIZE[1] / COVER_STRIP_RIGHTS_SIZE[0])
  pdf.addImage(COVER_STRIP_RIGHTS, 'PNG', 91, 8.7, rw, rh, undefined, 'FAST')

  // Circled arrow (vector) + tagline, top-right.
  const cx = 158.1, cy = 10.3
  setC(pdf, WHITE, 'draw')
  pdf.setLineWidth(0.22)
  pdf.circle(cx, cy, 2.9, 'S')
  pdf.line(cx - 1.3, cy, cx + 1.3, cy)
  pdf.line(cx + 0.35, cy - 0.95, cx + 1.3, cy)
  pdf.line(cx + 0.35, cy + 0.95, cx + 1.3, cy)
  pdf.setFont(AKR(), 'normal')
  pdf.setFontSize(8.9)
  pdf.text('Make AI make sense®', 164.6, 11.3)

  // ── Title: Akkurat Light, all caps, up to 3 lines ──
  const titleLines = (title || (locale === 'id' ? 'Laporan Analisis\nOperasional\nBisnis' : 'Business Operation\nAssessment\nReport'))
    .toUpperCase().split('\n').slice(0, 3)
  setC(pdf, WHITE, 'text')
  pdf.setFont(AKL(), 'normal')
  let tfs = 24
  pdf.setFontSize(tfs)
  const maxTitleW = 120
  const widest = Math.max(...titleLines.map((l) => pdf.getTextWidth(l)))
  if (widest > maxTitleW) { tfs = tfs * (maxTitleW / widest); pdf.setFontSize(tfs) }
  const titleGap = 9.4 * (tfs / 24)
  const lastBaseline = 154.1
  const firstBaseline = lastBaseline - (titleLines.length - 1) * titleGap
  titleLines.forEach((l, i) => pdf.text(l, 10.6, firstBaseline + i * titleGap))

  // Rule under the title.
  setC(pdf, WHITE, 'draw')
  pdf.setLineWidth(0.2)
  pdf.line(10.1, 165.5, 95.7, 165.5)

  // ── Company name (mint, caps) + date (DD MM YY) ──
  if (meta?.company) {
    const company = meta.company.toUpperCase()
    setC(pdf, '#c8fdda', 'text')
    pdf.setFont(akkuratCovers(company) ? AKL() : F(), 'normal')
    let cfs = 14.8
    pdf.setFontSize(cfs)
    const maxW = PAGE_W - 2 * CML
    const cw = pdf.getTextWidth(company)
    if (cw > maxW) { cfs = cfs * (maxW / cw); pdf.setFontSize(cfs) }
    pdf.text(company, 10.5, 179.8)
  }
  if (meta?.date) {
    let fd = meta.date
    const d = new Date(meta.date)
    if (!isNaN(d.getTime())) {
      fd = `${String(d.getDate()).padStart(2, '0')} ${String(d.getMonth() + 1).padStart(2, '0')} ${String(d.getFullYear()).slice(-2)}`
    }
    setC(pdf, '#e8f6f4', 'text')
    pdf.setFont(AKL(), 'normal')
    pdf.setFontSize(14.8)
    // +0.1mm tracking matches the design's 20.7mm for "DD MM YY".
    pdf.text(fd.toUpperCase(), 10.7, 188.3, { charSpace: 0.1 })
  }

  // ── Bottom: wordmark left, design-labs badge right ──
  const ww = 47.7
  const wh = ww * (COVER_WORDMARK_TRIM_SIZE[1] / COVER_WORDMARK_TRIM_SIZE[0])
  pdf.addImage(COVER_WORDMARK_TRIM, 'PNG', 11.3, 287.7 - wh, ww, wh, undefined, 'FAST')
  const bw = 17.9
  const bh = bw * (COVER_STRIP_LABS_SIZE[1] / COVER_STRIP_LABS_SIZE[0])
  pdf.addImage(COVER_STRIP_LABS, 'PNG', 182.8, 288.3 - bh, bw, bh, undefined, 'FAST')
}
