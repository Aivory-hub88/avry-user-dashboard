/** Transformation Roadmap, PDF. Layout comes from lib/pdfReport.ts. */
import type jsPDF from 'jspdf'
import type { AiryRoadmap } from '@/types/roadmap'
import { CW, INK, ML, drawPoweredByAether, setC } from '@/lib/pdfExport'
import { type Cell, GREEN, GREEN_SOFT, type Locale, NEGATIVE, type Style, T, reportCode, startReport } from '@/lib/pdfReport'
import { plain } from '@/lib/diagnosticReportText'
import { getKpiStatus } from '@/lib/kpiStatus'

export interface RoadmapProgress {
  /** Ticked milestones, by phase id and milestone id. */
  checked: Record<string, Record<string, boolean>>
  /** Actual values typed in by the user, by KPI id. */
  actuals: Record<string, string>
  /** Phases marked complete, by phase id. */
  completes: Record<string, boolean>
}

export async function buildRoadmapPdf(roadmap: AiryRoadmap, progress: RoadmapProgress, locale: Locale = 'en', companyName?: string, date = new Date()): Promise<jsPDF> {
  const id = locale === 'id'
  const tr = (en: string, idn: string) => (id ? idn : en)
  const text = (v: unknown) => (v == null || typeof v === 'object' ? '' : plain(String(v), locale))
  const company = text(companyName) || tr('Your organisation', 'Organisasi Anda')
  const phases = roadmap.phases.map((p) => {
    const ticked = progress.checked[p.id] ?? {}
    const milestones = (p.milestones ?? []).map((m) => ({ title: text(m.title), body: text(m.description), done: !!ticked[m.id] }))
    return { ...p, name: text(p.name), timeframe: text(p.timeframe), milestones, done: milestones.filter((m) => m.done).length, complete: !!progress.completes[p.id] }
  })
  const total = phases.reduce((n, p) => n + p.milestones.length, 0)
  const done = phases.reduce((n, p) => n + p.done, 0)
  const pct = total > 0 ? Math.round((done / total) * 100) : 0
  const doneOf = (a: number, b: number) => tr(`${a} of ${b} milestones done`, `${a} dari ${b} milestone selesai`)

  const r = await startReport(tr('Transformation\nRoadmap', 'Roadmap\nTransformasi'), company, date, locale)
  const { pdf } = r

  // ── Summary ───────────────────────────────────────────────────────────────
  r.section(tr('Summary', 'Ringkasan'), 40, [tr(
    'The phases, milestones and KPIs that take your Blueprint into daily use. Progress is as recorded on the day this file was made.',
    'Fase, milestone, dan KPI untuk menjalankan Blueprint Anda. Progres dicatat sesuai hari dokumen ini dibuat.')])
  r.tiles([
    { label: tr('Progress', 'Progres'), value: `${pct}%`, note: tr('of all milestones', 'dari semua milestone') },
    { label: tr('Milestones', 'Milestone'), value: tr(`${done} of ${total}`, `${done} dari ${total}`), note: tr('done', 'selesai') },
    { label: tr('Phases', 'Fase'), value: String(phases.length), note: tr(`${phases.filter((p) => p.complete).length} complete`, `${phases.filter((p) => p.complete).length} selesai`) },
  ])
  r.meter(ML, r.y, CW, 5, pct)
  r.y += 9
  r.subhead(tr('Order of work', 'Urutan pengerjaan'))
  for (let i = 0; i < phases.length; i += 4) {
    r.steps(phases.slice(i, i + 4).map((p) => ({ title: p.name, body: [p.timeframe, doneOf(p.done, p.milestones.length)].filter(Boolean).join('\n') })), tr('Phase', 'Fase'), i)
  }
  const toc = { page: pdf.getCurrentPageInfo().pageNumber, y: r.y + 6 }

  // ── Phases ────────────────────────────────────────────────────────────────
  r.page()
  const box = 3.2
  const textX = ML + 9
  const tagW = 24
  const titleW = CW - 9 - tagW
  const title: Style = { size: T.item, bold: true }
  const STATUS: Record<string, Cell> = {
    green: { tag: tr('On target', 'Sesuai target'), fill: GREEN },
    yellow: { tag: tr('In progress', 'Dalam progres'), fill: GREEN_SOFT },
    red: { tag: tr('Below target', 'Di bawah target'), fill: NEGATIVE },
    none: '',
  }
  for (const [i, p] of phases.entries()) {
    r.section(p.name, 60, [text(p.description)].filter(Boolean))
    r.need(16)
    r.label([`${tr('Phase', 'Fase')} ${i + 1}`, p.timeframe, doneOf(p.done, p.milestones.length)].filter(Boolean).join(' / '), ML, r.y, CW - 40)
    if (p.complete) r.tag(tr('Phase complete', 'Fase selesai'), ML + CW, r.y, GREEN, 'right')
    r.y += 6
    r.meter(ML, r.y, CW, 4, p.milestones.length > 0 ? (p.done / p.milestones.length) * 100 : 0)
    r.y += 8

    if (p.milestones.length > 0) {
      const height = (m: (typeof p.milestones)[number]) => r.height(m.title, titleW, title) + (m.body ? r.height(m.body, titleW) + 0.5 : 0) + 5
      r.subhead(tr('Milestones', 'Milestone'), height(p.milestones[0]))
      for (const m of p.milestones) {
        const h = height(m)
        r.need(h)
        r.rule()
        setC(pdf, INK, 'fill')
        setC(pdf, INK, 'draw')
        pdf.setLineWidth(0.25)
        pdf.rect(ML, r.y + 3.4, box, box, m.done ? 'FD' : 'S')
        const th = r.at(m.title, textX, r.y + 2.2, titleW, title)
        if (m.body) r.at(m.body, textX, r.y + 2.7 + th, titleW)
        if (m.done) r.label(tr('Done', 'Selesai'), ML + CW - tagW, r.y + 3.3, tagW, { align: 'right', tone: 'accent', bold: true })
        r.y += h
      }
      r.rule()
      r.y += 4
    }

    const kpis = p.kpis ?? []
    if (kpis.length > 0) {
      r.subhead('KPI', 22)
      r.table([
        { title: tr('Measure', 'Ukuran'), w: 62, bold: true },
        { title: 'Target', w: 46 },
        { title: tr('Actual', 'Aktual'), w: 34 },
        { title: kpis.some((k) => getKpiStatus(k.target, progress.actuals[k.id], k.label) !== 'none') ? 'Status' : '', w: CW - 142 },
      ], kpis.map((k) => {
        const actual = text(progress.actuals[k.id])
        return [text(k.label), text(k.target), actual || tr('Not filled in', 'Belum diisi'), STATUS[getKpiStatus(k.target, progress.actuals[k.id], k.label)]]
      }))
    }
  }
  r.need(12)
  drawPoweredByAether(pdf, ML, r.y + 9, 'dark', locale)

  await r.finish(reportCode('TRM', date), company, toc)
  return pdf
}

export async function exportRoadmapPdf(roadmap: AiryRoadmap, progress: RoadmapProgress, locale: Locale = 'en', companyName?: string) {
  const pdf = await buildRoadmapPdf(roadmap, progress, locale, companyName)
  const name = (companyName || 'Company').replace(/[^a-zA-Z0-9-_]/g, '-').replace(/-+/g, '-').slice(0, 40)
  pdf.save(`Aivory-Roadmap-${name}-${new Date().toISOString().slice(0, 10)}.pdf`)
}
