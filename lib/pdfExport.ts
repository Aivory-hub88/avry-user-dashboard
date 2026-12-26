/**
 * Shared PDF parts: embedded Manrope, covers, page primitives and the Aivory
 * marks. Used by the Blueprint and Roadmap exports and by the Deep Diagnostic
 * report (lib/diagnosticReportPdf.ts).
 * Falls back to Helvetica when a font cannot be embedded.
 */

import jsPDF from 'jspdf'
import { asset } from '@/lib/asset'
import { COVER_FRONT_BG, COVER_BACK_BG, SIGNATURE_WHITE, COVER_WORDMARK_TRIM, COVER_WORDMARK_TRIM_SIZE, COVER_BACK_LOCKUP, COVER_BACK_LOCKUP_SIZE, COVER_STRIP_RIGHTS, COVER_STRIP_RIGHTS_SIZE, COVER_STRIP_LABS, COVER_STRIP_LABS_SIZE, AETHER_WHITE, AETHER_DARK, AETHER_SIZE } from '@/lib/pdfAssets'

// ── Inner-page palette ─────────────────────────────────────────────────────────
export const INK       = '#0a1a0f'   // primary text, display values
export const ACCENT    = '#3a7a3a'   // section labels, bars, badges, ring arc
// NOTE: greys below are tuned to clear WCAG AA (>=4.5:1) against #ffffff.
// The previous values (#888/#bbb/#aaa/#999/#ccc) fell as low as ~1.3:1 and
// were effectively unreadable in print/PDF — this was a real defect, not a
// stylistic choice, so it's fixed here rather than left as-is.
export const MUTED     = '#5c5c5c'   // body text, descriptions (~7.0:1)
export const LABEL     = '#6e6e6e'   // unit text (~5.1:1)
export const TRACK     = '#e8e8e4'   // bar tracks, grid borders, cell dividers
export const RULE      = '#e0e0d8'   // section-label rule, card borders
export const FOOTER_C  = '#767676'   // footer text (~4.5:1, deliberately the dimmest passing grey)
export const SEC_LBL   = '#6a9a6a'   // diagnostic context values
export const CONTENT_C = '#666666'

// Cover palette (unchanged — dark bg images)
const COVER_BG  = '#1e3327'

// ── Layout ─────────────────────────────────────────────────────────────────────
export const PAGE_W = 210
export const PAGE_H = 297
export const ML = 18
export const MR = 18
export const CW = PAGE_W - ML - MR

// TYPE SCALE (pt) — font sizes already in use in this file, named by role:
//   TS.micro    = 6      unit text, badge micro-labels, footnote disclaimers
//   TS.caption  = 6.4    metric captions, "vs median" notes, footer stat labels
//   TS.label    = 7      section labels (sectionLabel), status labels
//   TS.small    = 7.5    step numbers ("01"), small headings, SCORE DRIVERS heading
//   TS.body     = 8.5    paragraph/list body copy (dimBar names, risk text, next-step bodies)
//   TS.value    = 10     narrative body copy, title-weight small headings
//   TS.subhead  = 11.5   card/opportunity/improvement titles (C1: bumped from
//                        10.5 so a bold subhead sits a clear SIZE step — not
//                        just a weight step — above the 10pt normal body it
//                        captions; the old 10.5-vs-10 gap read as "same size,
//                        slightly bolder", i.e. the muddy hierarchy C1 fixes)
//   TS.metric   = 11.5   metric-grid values
//   TS.display  = 19     supporting tile figures (financial metric tiles)
//   TS.hero     = 30     the ONE dominant metric per section (C2) — ~3× the
//                        supporting figures around it (score ring uses ~30pt
//                        Doto to the dimension numbers' 10pt; the Financial
//                        Case hero mirrors that ratio)
// Not every call site has been migrated to reference TS — see the file-level
// design-QA notes — but new/edited sections should pick a rung from this
// scale rather than adding another one-off size.
export const TS = { micro: 6, caption: 6.4, label: 7, small: 7.5, body: 8.5, value: 10, title: 10.5, subhead: 11.5, metric: 11.5, sectionHeadline: 13, display: 19, hero: 30 } as const

// ── Font helpers ───────────────────────────────────────────────────────────────
// Manrope / Doto are embedded from public/fonts by loadManrope() below;
// helvetica is the fallback when that fails. Never call setFont with a literal
// family or with 'italic' on Manrope — use F()/FB()/FD() and IT().
let FONT_LOADED = false
let DOTO_LOADED = false
export const F  = () => FONT_LOADED ? 'Manrope' : 'helvetica'
export const FB = () => FONT_LOADED ? 'Manrope' : 'helvetica'

/** Geist Mono, for the small labels of the Deep Diagnostic report. Loaded on demand; falls back to Manrope. */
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

/** Letter-spaced text — simulates CSS letter-spacing (spacing in mm). */
export function spacedText(
  pdf: jsPDF, text: string, x: number, y: number, spacing: number,
  opts?: { align?: 'left' | 'center' | 'right' },
): number {
  let totalW = 0
  for (const ch of text) totalW += pdf.getTextWidth(ch)
  totalW += Math.max(0, text.length - 1) * spacing

  let sx = x
  if (opts?.align === 'center') sx = x - totalW / 2
  else if (opts?.align === 'right') sx = x - totalW

  for (const ch of text) {
    pdf.text(ch, sx, y)
    sx += pdf.getTextWidth(ch) + spacing
  }
  return totalW
}

// ── Font loader — embeds the real Manrope + Doto TTFs (public/fonts) into the
// jsPDF document so rendered text is actually Manrope/Doto, not Helvetica.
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

  try {
    const doto = await fetchAsBase64(asset(`/fonts/Doto-Regular.ttf?v=${FONT_ASSET_VERSION}`))
    if (doto) {
      pdf.addFileToVFS('Doto-Regular.ttf', doto)
      pdf.addFont('Doto-Regular.ttf', 'Doto', 'normal')
      DOTO_LOADED = true
      disableFontSubsetting(pdf, 'Doto', ['normal'])
    }
  } catch {
    DOTO_LOADED = false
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
//  PAGE PRIMITIVES — inner pages
// ══════════════════════════════════════════════════════════════════════════════

/** White background fill for every inner page. */
// Soft warm-white radial gradient shared with the free-diagnostic card
// (radial-gradient(120% 90% at 28% 0%, #fff, #fbfaf7 45%, #f2f0ea)). Rendered
// once to a canvas and cached, so every inner page carries the same subtle
// paper texture instead of flat white. Falls back to flat white if the canvas
// is unavailable (SSR / no DOM) — the page still prints.
let _contentBgCache: string | null = null
function getContentBg(): string | null {
  if (_contentBgCache) return _contentBgCache
  try {
    if (typeof document === 'undefined') return null
    const canvas = document.createElement('canvas')
    const scale = 3
    canvas.width = PAGE_W * scale
    canvas.height = PAGE_H * scale
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    const cx = canvas.width * 0.28
    const r = Math.max(canvas.width, canvas.height) * 1.05
    const grad = ctx.createRadialGradient(cx, 0, 0, cx, 0, r)
    grad.addColorStop(0, '#ffffff')
    grad.addColorStop(0.45, '#fbfaf7')
    grad.addColorStop(1, '#f2f0ea')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    _contentBgCache = canvas.toDataURL('image/png')
    return _contentBgCache
  } catch {
    return null
  }
}

export function pageBg(pdf: jsPDF) {
  const bg = getContentBg()
  if (bg) {
    pdf.addImage(bg, 'PNG', 0, 0, PAGE_W, PAGE_H, undefined, 'FAST')
  } else {
    setC(pdf, '#ffffff', 'fill')
    pdf.rect(0, 0, PAGE_W, PAGE_H, 'F')
  }
}

/** Footer: AIVORY™ · CONFIDENTIAL left, aivory.uk right, divider above. */
export function pageFooter(pdf: jsPDF) {
  const fY = PAGE_H - 8
  // Divider line above footer
  setC(pdf, TRACK, 'draw')
  pdf.setLineWidth(0.18)
  pdf.line(ML, fY - 4, ML + CW, fY - 4)
  // Footer text
  setC(pdf, FOOTER_C, 'text')
  pdf.setFont(F(), 'normal')
  pdf.setFontSize(7) // 9px
  spacedText(pdf, 'AIVORY\u2122 \u00b7 CONFIDENTIAL', ML, fY, 0.25) // 0.1em
  spacedText(pdf, 'AIVORY.UK', PAGE_W - MR, fY, 0.25, { align: 'right' })
}

/** Section label: 9px uppercase #6a9a6a, 0.5px rule extending right, 10mm margin-bottom. */
export function sectionLabel(pdf: jsPDF, y: number, title: string): number {
  setC(pdf, SEC_LBL, 'text')
  pdf.setFont(FB(), 'bold')
  // Section headline must read as a HEADLINE — clearly larger than body copy.
  // It previously rendered at 7pt against 10pt body (renderNarrative), i.e.
  // 30% SMALLER than the text it introduced, which collapsed the hierarchy on
  // the printed page. TS.sectionHeadline (13pt) is ~1.3x body so the level is
  // unmistakable at a glance.
  pdf.setFontSize(TS.sectionHeadline)
  // Tracking eased from 0.5 → 0.35: letter-spacing that reads as deliberate at
  // 7pt becomes gappy once the glyphs are nearly twice the size.
  const tw = spacedText(pdf, title.toUpperCase(), ML, y, 0.35)

  // Extending rule — centred on the cap height of the (now taller) headline
  // rather than the old fixed −1.2mm, which would have crossed through the
  // glyphs. Cap height ≈ fontSize(pt) × 0.3528 mm/pt × ~0.7.
  const capHeight = TS.sectionHeadline * 0.3528 * 0.7
  setC(pdf, RULE, 'draw')
  pdf.setLineWidth(0.18) // 0.5px
  pdf.line(ML + tw + 4, y - capHeight / 2, ML + CW, y - capHeight / 2)

  return y + 12 // headline is taller — a little more breathing room beneath
}

/**
 * Renders a narrative block and returns the new Y position.
 * Pass `checkPage` (the caller's local page-break helper, returning the
 * possibly-reset y) so a long paragraph triggers a page break BEFORE
 * drawing instead of overflowing past the page boundary — mirrors
 * `bullet()`'s measure-then-checkPage order. `checkPage` mutates the
 * caller's own `y` via closure, so its return value (not just the call)
 * must be re-assigned here to keep this function's local `y` in sync.
 */
export function renderNarrative(pdf: jsPDF, y: number, text: string, checkPage?: (needed: number) => number): number {
  pdf.setFont(F(), 'normal')
  pdf.setFontSize(10) // Increased for better readability
  const lines = pdf.splitTextToSize(text, CW)
  if (checkPage) y = checkPage(lines.length * 5.2 + 8)
  setC(pdf, CONTENT_C, 'text')
  pdf.setLineHeightFactor(1.5)
  pdf.text(lines, ML, y + 4)
  pdf.setLineHeightFactor(1.15)
  return y + lines.length * 5.2 + 8
}

/** 0.5px horizontal divider in TRACK colour. */
export function thinDiv(pdf: jsPDF, y: number, x1 = ML, x2 = ML + CW): number {
  setC(pdf, TRACK, 'draw')
  pdf.setLineWidth(0.18)
  pdf.line(x1, y, x2, y)
  return y + 4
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

/**
 * Reusable dark "A NOTE FROM AIVORY" letter page — opens the
 * Blueprint and Roadmap exports, with the white Aivory signature.
 * Adds its own page. footerStats renders the grounding data strip.
 */
export function renderAivoryNote(
  doc: jsPDF,
  opts: {
    greeting: string
    paragraphs: string[]
    footerStats?: Array<{ label: string; value: string; align?: 'left' | 'right' }>
  },
  locale: Locale = 'en',
) {
  doc.addPage()
  setC(doc, COVER_BG, 'fill')
  doc.rect(0, 0, PAGE_W, PAGE_H, 'F')

  const cx = ML

  setC(doc, '#8fb87f', 'text')
  doc.setFont(FB(), 'bold')
  doc.setFontSize(7.5)
  spacedText(doc, locale === 'id' ? 'CATATAN DARI AIVORY' : 'A NOTE FROM AIVORY', cx, 58, 0.5)

  setC(doc, '#ffffff', 'text')
  doc.setFont(F(), 'normal')
  doc.setFontSize(17)
  doc.text(opts.greeting, cx, 78)

  setC(doc, '#dce8d6', 'text')
  doc.setFont(F(), 'normal')
  doc.setFontSize(11.5)
  doc.setLineHeightFactor(1.7)
  let ny = 94
  opts.paragraphs.forEach((p) => {
    const lines = doc.splitTextToSize(p, CW - 10)
    doc.text(lines, cx, ny)
    ny += lines.length * 6.3 + 8
  })
  doc.setLineHeightFactor(1.15)

  ny += 6
  setC(doc, '#8fb87f', 'text')
  doc.setFont(F(), 'normal')
  doc.setFontSize(11)
  doc.text(locale === 'id' ? 'Salam hangat, Tim Aivory' : 'Warmly, The Aivory Team', cx, ny)

  const sigW = 46
  const sigH = sigW * (62.9 / 498.7)
  doc.addImage(SIGNATURE_WHITE, 'PNG', cx, ny + 8, sigW, sigH, undefined, 'FAST')

  if (opts.footerStats?.length) {
    const stripY = PAGE_H - 46
    setC(doc, '#3f5c46', 'draw')
    doc.setLineWidth(0.18)
    doc.line(ML, stripY, ML + CW, stripY)
    opts.footerStats.forEach((st) => {
      const align = st.align ?? 'left'
      const x = align === 'right' ? ML + CW : ML
      setC(doc, '#8fb87f', 'text')
      doc.setFont(FB(), 'bold')
      doc.setFontSize(6.4)
      spacedText(doc, st.label.toUpperCase(), x, stripY + 9, 0.3, { align })
      setC(doc, '#ffffff', 'text')
      doc.setFont(F(), 'normal')
      doc.setFontSize(13)
      spacedText(doc, st.value, x, stripY + 20, 0.2, { align })
    })
  }
}
