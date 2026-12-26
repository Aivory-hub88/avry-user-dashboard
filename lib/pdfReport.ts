/**
 * Layout system of the Aivory PDF reports (Deep Diagnostic, Blueprint, Roadmap).
 *
 * Same system as the Aivory Institute proposals: a coded header strip, large section numbers, Geist Mono labels,
 * a thick rule to open a group and hairlines inside it, meters made of blocks, tags for levels. No tinted boxes.
 * Weight follows importance: bold for titles and for the figure a table adds up to, regular for everything else.
 */
import jsPDF from 'jspdf'
import {
  CW, F, FB, FM, INK, ML, MR, PAGE_H, PAGE_W,
  applyPremiumCovers, loadGeistMono, loadManrope, setC,
} from '@/lib/pdfExport'
import { drawWordmark } from '@/lib/pdfWordmark'

export type Locale = 'en' | 'id'
const PAPER = '#f4f3f0'
/** The green of the cover. */
export const GREEN = '#1f5646'
export const GREEN_SOFT = '#6f9486'
const BODY = '#3a3a37'
export const SOFT = '#57564f'
export const NEGATIVE = '#a83232'
/** Type scale, pt. */
export const T = { number: 44, section: 20, figure: 19, subhead: 12.5, item: 10.5, body: 9.5, small: 8.5, mono: 6.8 } as const
/** Fill of a level tag. */
export const LEVEL = { high: INK, medium: GREEN, low: GREEN_SOFT } as const
const MM = 0.3528
const TOP = 24
export const BOTTOM = PAGE_H - 22
/** Second column: section titles and the text of label rows start here. */
export const COL = 46
/** Paragraphs stop here so a line stays readable; tables use the full width. */
export const TEXT_W = 150
type Tone = 'ink' | 'body' | 'soft' | 'accent' | 'negative'
const TONE: Record<Tone, string> = { ink: INK, body: BODY, soft: SOFT, accent: GREEN, negative: NEGATIVE }
export interface Style { size?: number; bold?: boolean; tone?: Tone; leading?: number; mono?: boolean }
export const MONO: Style = { size: T.mono, mono: true, tone: 'ink' }
export interface Row { label: string; value: string; strong?: boolean; negative?: boolean }
export interface Column { title: string; w: number; bold?: boolean }
export type Cell = string | { tag: string; fill: string }

export class Report {
  y = TOP
  readonly toc: { title: string; page: number; opensPage: boolean }[] = []
  private fresh = true
  /** The next rule opens a group and is drawn thick. */
  private opening = true

  constructor(readonly pdf: jsPDF, readonly locale: Locale) {}

  page() {
    this.pdf.addPage()
    setC(this.pdf, PAPER, 'fill')
    this.pdf.rect(0, 0, PAGE_W, PAGE_H, 'F')
    this.y = TOP
    this.fresh = true
  }

  need(h: number) {
    if (this.y + h > BOTTOM && !this.fresh) this.page()
  }

  gap(h: number) {
    if (!this.fresh) this.y += h
  }

  private style(s: Style) {
    const size = s.size ?? T.body
    this.pdf.setFont(s.mono ? FM() : s.bold ? FB() : F(), s.bold ? 'bold' : 'normal')
    this.pdf.setFontSize(size)
    return size * MM * (s.leading ?? 1.5)
  }

  lines(text: string, w: number, s: Style = {}): string[] {
    this.style(s)
    // A currency symbol never ends a line without its amount.
    return this.pdf.splitTextToSize(text.replace(/\b([A-Z][A-Za-z]{1,2}) (?=\d)/g, '$1\u00a0'), w) as string[]
  }

  height(text: string, w: number, s: Style = {}): number {
    const n = this.lines(text, w, s).length
    return n * this.style(s)
  }

  /** Draws text with its top at `y`; returns the height used. Never breaks a page. */
  at(text: string, x: number, y: number, w: number, s: Style & { align?: 'left' | 'right' } = {}): number {
    const lines = this.lines(text, w, s)
    const lh = this.style(s)
    const size = (s.size ?? T.body) * MM
    setC(this.pdf, TONE[s.tone ?? (s.bold ? 'ink' : 'body')], 'text')
    lines.forEach((l, i) => this.pdf.text(l, s.align === 'right' ? x + w : x, y + (lh - size) / 2 + size * 0.8 + i * lh, { align: s.align ?? 'left' }))
    this.fresh = false
    return lines.length * lh
  }

  text(text: string, s: Style & { w?: number; after?: number } = {}) {
    const w = s.w ?? TEXT_W
    const lh = this.style(s)
    // Long paragraphs break across pages line by line; short ones move as a whole.
    for (const chunk of this.chunks(this.lines(text, w, s), lh)) this.y += this.at(chunk.join('\n'), ML, this.y, w, s)
    this.y += s.after ?? 3
  }

  private *chunks(lines: string[], lh: number): Generator<string[]> {
    if (lines.length <= 5) { this.need(lines.length * lh); yield lines; return }
    let rest = lines
    while (rest.length > 0) {
      let n = Math.floor((BOTTOM - this.y) / lh)
      if (n < Math.min(3, rest.length)) { this.page(); n = Math.floor((BOTTOM - this.y) / lh) }
      if (rest.length - n === 1) n -= 1
      yield rest.slice(0, n)
      rest = rest.slice(n)
      if (rest.length > 0) this.page()
    }
  }

  /** Thick when it opens a group, a hairline between and after its rows. */
  rule() {
    this.line(ML, ML + CW, this.y, this.opening)
    this.opening = false
  }

  line(x1: number, x2: number, y: number, thick = false) {
    setC(this.pdf, INK, 'draw')
    this.pdf.setLineWidth(thick ? 0.75 : 0.15)
    this.pdf.line(x1, y, x2, y)
  }

  /** Small mono label in capitals. */
  label(text: string, x: number, y: number, w: number, s: Style & { align?: 'left' | 'right' } = {}): number {
    return this.at(text.toUpperCase(), x, y, w, { ...MONO, ...s })
  }

  /** Filled label for a level. Returns its width. */
  tag(text: string, x: number, y: number, fill: string, align: 'left' | 'right' = 'left'): number {
    this.style({ ...MONO, bold: true })
    const w = this.pdf.getTextWidth(text.toUpperCase()) + 3.2
    const left = align === 'right' ? x - w : x
    setC(this.pdf, fill, 'fill')
    this.pdf.rect(left, y, w, 4, 'F')
    setC(this.pdf, '#ffffff', 'text')
    this.pdf.text(text.toUpperCase(), left + 1.6, y + 2.85)
    return w
  }

  /** Score as a row of 20 blocks, five points each; the last one is filled in part. */
  meter(x: number, y: number, w: number, h: number, score: number) {
    const n = 20
    const gap = 0.6
    const bw = (w - gap * (n - 1)) / n
    setC(this.pdf, INK, 'fill')
    setC(this.pdf, INK, 'draw')
    this.pdf.setLineWidth(0.15)
    for (let i = 0; i < n; i++) {
      const part = Math.max(0, Math.min(1, score / 5 - i))
      if (part > 0) this.pdf.rect(x + i * (bw + gap), y, bw * part, h, 'F')
      this.pdf.rect(x + i * (bw + gap), y, bw, h, 'S')
    }
  }

  /** Starts a section. `first` is the height of the content that must stay with the heading. */
  section(title: string, first = 40, lead: string[] = []) {
    const w = CW - COL
    const head: Style = { size: T.section, bold: true, leading: 1.2 }
    const leadH = lead.reduce((sum, p) => sum + this.height(p, w) + 1.5, 0)
    const h = Math.max(14, this.height(title, w, head) + (lead.length ? 1.5 + leadH : 0)) + 5
    this.gap(12)
    this.need(h + first)
    this.toc.push({ title, page: this.pdf.getCurrentPageInfo().pageNumber, opensPage: this.fresh })
    setC(this.pdf, GREEN, 'text')
    this.pdf.setFont(FB(), 'bold')
    this.pdf.setFontSize(T.number)
    this.pdf.text(String(this.toc.length).padStart(2, '0'), ML - 0.8, this.y + 12, { charSpace: -0.8 })
    let y = this.y + this.at(title, ML + COL, this.y, w, head) + 1.5
    for (const p of lead) y += this.at(p, ML + COL, y, w) + 1.5
    this.y += h
    this.opening = true
  }

  subhead(title: string, first = 20) {
    this.gap(6)
    this.need(8 + first)
    this.y += this.at(title, ML, this.y, CW, { size: T.subhead, bold: true }) + 1.5
    this.opening = true
  }

  /** Mono column titles above a table. */
  columns(cols: { text: string; x: number; w: number; align?: 'left' | 'right' }[]) {
    for (const c of cols) this.label(c.text, c.x, this.y, c.w, { bold: true, align: c.align })
    this.y += 5
    this.opening = true
  }

  /** Label left, amount right. A note under the table stays on the page of the last row. */
  amounts(rows: Row[], note = '') {
    const vw = 62
    const small: Style = { size: T.small, tone: 'soft' }
    const noteH = note ? this.height(note, TEXT_W, small) + 4 : 0
    for (const [i, r] of rows.entries()) {
      const st: Style = { bold: r.strong }
      const h = Math.max(this.height(r.label, CW - vw - 4, st), this.height(r.value, vw, { bold: r.strong })) + 3.4
      this.need(h + (i === rows.length - 1 ? noteH : 0))
      this.rule()
      this.at(r.label, ML, this.y + 1.7, CW - vw - 4, st)
      this.at(r.value, ML + CW - vw, this.y + 1.7, vw, { bold: r.strong, tone: r.negative ? 'negative' : undefined, align: 'right' })
      this.y += h
    }
    this.rule()
    this.y += 4
    if (note) this.text(note, small)
  }

  /** Label in a narrow left column, text on the right. */
  facts(rows: { label: string; lines: string[]; leadBold?: boolean }[], labelW = COL) {
    for (const r of rows) {
      const w = CW - labelW
      const hs = r.lines.map((l, i) => this.height(l, w, { bold: r.leadBold && i === 0 }))
      const h = Math.max(this.height(r.label.toUpperCase(), labelW - 5, MONO) + 1, hs.reduce((a, b) => a + b, 0) + (r.lines.length - 1)) + 3.4
      this.need(h)
      this.rule()
      this.label(r.label, ML, this.y + 2.3, labelW - 5)
      let ly = this.y + 1.7
      r.lines.forEach((l, i) => { this.at(l, ML + labelW, ly, w, { bold: r.leadBold && i === 0 }); ly += hs[i] + 1 })
      this.y += h
    }
    this.rule()
    this.y += 4
  }

  /** Short items, one per row with a hairline between them. */
  bullets(items: string[]) {
    for (const text of items) {
      const h = this.height(text, CW - 9) + 3.4
      this.need(h)
      this.rule()
      setC(this.pdf, GREEN, 'fill')
      this.pdf.rect(ML, this.y + 3.5, 1.8, 1.8, 'F')
      this.at(text, ML + 9, this.y + 1.7, CW - 9)
      this.y += h
    }
    this.rule()
    this.y += 4
  }

  private stepWidth(n: number) {
    return (CW - 5 * (n - 1)) / n
  }

  stepsHeight(steps: { title: string; body: string }[]): number {
    const w = this.stepWidth(steps.length)
    return Math.max(...steps.map((s) => this.height(s.title, w, { size: T.item, bold: true, leading: 1.3 }) + this.height(s.body, w, { size: T.small }))) + 14
  }

  /** Steps side by side, each under its own thick rule with a marker. */
  steps(steps: { title: string; body: string }[], name: string, offset = 0) {
    const w = this.stepWidth(steps.length)
    const h = this.stepsHeight(steps)
    this.need(h)
    steps.forEach((s, i) => {
      const x = ML + i * (w + 5)
      this.label(`${name} ${offset + i + 1}`, x, this.y, w)
      this.line(x, x + w, this.y + 6, true)
      setC(this.pdf, GREEN, 'fill')
      this.pdf.rect(x, this.y + 4.6, 2.8, 2.8, 'F')
      const th = this.at(s.title, x, this.y + 9, w, { size: T.item, bold: true, leading: 1.3 })
      this.at(s.body, x, this.y + 10 + th, w, { size: T.small })
    })
    this.y += h
  }

  /** Shortens text to one line of width `w`. */
  fit(text: string, w: number, s: Style = {}): string {
    this.style(s)
    if (this.pdf.getTextWidth(text) <= w) return text
    let t = text
    while (t.length > 1 && this.pdf.getTextWidth(`${t.trimEnd()}...`) > w) t = t.slice(0, -1)
    return `${t.trimEnd()}...`
  }

  /** Key figures side by side, each under a thick rule. */
  tiles(tiles: { label: string; value: string; note: string }[]) {
    const n = Math.max(2, tiles.length)
    const tileW = (CW - 5 * (n - 1)) / n
    // One size for all figures: the largest at which the longest amount still fits its column.
    let figure: number = T.figure
    while (figure > 9 && tiles.some((t) => this.lines(t.value, 999, { size: figure, bold: true }) && this.pdf.getTextWidth(t.value) > tileW)) figure -= 0.5
    tiles.forEach((t, i) => {
      const x = ML + i * (tileW + 5)
      this.line(x, x + tileW, this.y, true)
      this.label(t.label, x, this.y + 2.5, tileW)
      this.at(t.value, x, this.y + 7, tileW + 1, { size: figure, bold: true, leading: 1.2 })
      this.at(t.note, x, this.y + 15.5, tileW, { size: T.small })
    })
    this.y += 23
  }

  /** Rows of text cells under mono column titles. Widths include the space to the next column. */
  table(cols: Column[], rows: Cell[][]) {
    if (rows.length === 0) return
    const pad = 5
    const x = cols.map((_, i) => ML + cols.slice(0, i).reduce((sum, c) => sum + c.w, 0))
    const w = cols.map((c, i) => c.w - (i < cols.length - 1 ? pad : 0))
    const cellH = (cell: Cell, i: number) => (typeof cell === 'string' ? this.height(cell, w[i], { bold: cols[i].bold }) : 5)
    const hs = rows.map((row) => Math.max(...row.map(cellH)) + 4)
    this.need(5 + hs[0])
    this.columns(cols.map((c, i) => ({ text: c.title, x: x[i], w: w[i] })))
    rows.forEach((row, n) => {
      this.need(hs[n])
      this.rule()
      row.forEach((cell, i) => {
        if (typeof cell === 'string') this.at(cell, x[i], this.y + 2, w[i], { bold: cols[i].bold })
        else this.tag(cell.tag, x[i], this.y + 2.6, cell.fill)
      })
      this.y += hs[n]
    })
    this.rule()
    this.y += 4
  }

  /** Header strip and footer. The section shown is the one the page opens with. */
  private frame(page: number, total: number, code: string, company: string) {
    const { pdf } = this
    const own = this.toc.findIndex((e) => e.page === page && e.opensPage)
    const index = own >= 0 ? own : Math.max(0, this.toc.findLastIndex((e) => e.page < page))
    this.label(code, ML, 10, COL)
    this.label(`§${String(index + 1).padStart(2, '0')}`, ML + COL, 10, 14)
    this.label(this.fit((this.toc[index]?.title ?? '').toUpperCase(), 80, MONO), ML + COL + 14, 10, 90)
    this.label(`${String(page).padStart(2, '0')} / ${total}`, ML + CW - 30, 10, 30, { align: 'right' })
    this.line(ML, ML + CW, 15.5)

    const y = PAGE_H - 11
    this.line(ML, ML + CW, y - 5)
    setC(pdf, INK, 'fill')
    drawWordmark(pdf, ML, y, 17)
    pdf.setFont(F(), 'normal')
    pdf.setFontSize(8)
    setC(pdf, BODY, 'text')
    pdf.text((pdf.splitTextToSize(company, 70) as string[])[0], ML + COL, y)
    this.label(code, PAGE_W - MR - 70, y - 3, 50, { align: 'right' })
    this.label(String(page), PAGE_W - MR - 15, y - 3, 15, { bold: true, align: 'right' })
  }

  /** Adds page headers, the contents list at `toc` if it fits there, and the back cover. Call once, last. */
  async finish(code: string, company: string, toc: { page: number; y: number }) {
    const { pdf } = this
    const last = pdf.getNumberOfPages()
    for (let p = 2; p <= last; p++) {
      pdf.setPage(p)
      this.frame(p, last + 1, code, company)
    }
    const rowH = 6
    const entries = this.toc.slice(1)
    const perCol = Math.ceil(entries.length / 2)
    if (toc.y + 6 + perCol * rowH < BOTTOM) {
      pdf.setPage(toc.page)
      this.label(this.locale === 'id' ? 'Isi laporan' : 'In this report', ML, toc.y, CW, { bold: true })
      const colW = (CW - 5) / 2
      entries.forEach((e, i) => {
        const x = ML + Math.floor(i / perCol) * (colW + 5)
        const y = toc.y + 5.5 + (i % perCol) * rowH
        this.line(x, x + colW, y, i % perCol === 0)
        this.label(String(i + 2).padStart(2, '0'), x, y + 1.5, 10)
        this.at(this.fit(e.title, colW - 21), x + 10, y + 0.6, colW - 20)
        this.label(String(e.page), x + colW - 10, y + 1.5, 10, { align: 'right' })
      })
    }
    pdf.setPage(last)
    pdf.addPage()
    await applyPremiumCovers(pdf, 'back', '', undefined, this.locale)
  }
}

/** Document code from the kind of document and its month, for example AIV-BOA-2612. */
export function reportCode(kind: string, date: Date): string {
  return `AIV-${kind}-${String(date.getFullYear()).slice(2)}${String(date.getMonth() + 1).padStart(2, '0')}`
}

/** Loads the fonts, draws the front cover and opens the first page. */
export async function startReport(title: string, company: string | undefined, date: Date, locale: Locale): Promise<Report> {
  const pdf = new jsPDF('p', 'mm', 'a4')
  await Promise.all([loadManrope(pdf), loadGeistMono(pdf)])
  await applyPremiumCovers(pdf, 'front', title, {
    company,
    date: date.toLocaleDateString(locale === 'id' ? 'id-ID' : 'en-GB', { day: '2-digit', month: 'long', year: 'numeric' }),
  }, locale)
  const r = new Report(pdf, locale)
  r.page()
  return r
}
