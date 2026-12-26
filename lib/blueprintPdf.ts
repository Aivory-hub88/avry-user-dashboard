/** Transformation Blueprint, PDF. Layout comes from lib/pdfReport.ts. The blueprint is AI output, so every field may be missing. */
import type jsPDF from 'jspdf'
import type { BlueprintV1, BlueprintV1WorkflowStep } from '@/types/blueprint'
import { CW, ML, drawPoweredByAether } from '@/lib/pdfExport'
import { COL, type Locale, type Style, T, reportCode, startReport } from '@/lib/pdfReport'
import { plain } from '@/lib/diagnosticReportText'

const STEP_NAMES: Record<BlueprintV1WorkflowStep['type'], [en: string, id: string]> = {
  ingestion: ['Get data', 'Ambil data'],
  ai_processing: ['AI processing', 'Proses AI'],
  decision: ['Decision', 'Keputusan'],
  execution: ['Action', 'Eksekusi'],
  notification: ['Notification', 'Notifikasi'],
  human_review: ['Human review', 'Cek manusia'],
}

export async function buildBlueprintPdf(blueprint: BlueprintV1, versionLabel: string, locale: Locale = 'en', date = new Date()): Promise<jsPDF> {
  const id = locale === 'id'
  const tr = (en: string, idn: string) => (id ? idn : en)
  const text = (v: unknown) => (v == null || typeof v === 'object' ? '' : plain(String(v), locale))
  const list = (v: unknown) => (Array.isArray(v) ? v : [v]).map(text).filter(Boolean)
  const sentence = (parts: string[]) => parts.filter(Boolean).join(', ')

  const { organization, diagnostic_summary: summary, strategic_objective: objective, system_architecture: system, risk_assessment: risk, deployment_plan: plan } = blueprint
  const modules = (Array.isArray(blueprint.workflow_modules) ? blueprint.workflow_modules : []).filter((m) => m?.name)
  const company = text(organization?.name) || tr('Your organisation', 'Organisasi Anda')
  const count = (n: number, one: string, many: string, idn: string) => `${n} ${id ? idn : n === 1 ? one : many}`

  const r = await startReport(tr('Transformation\nBlueprint', 'Blueprint\nTransformasi'), company, date, locale)
  const { pdf } = r

  // ── Summary ───────────────────────────────────────────────────────────────
  r.section(tr('Summary', 'Ringkasan'), 40, [tr(
    'What to build, with which data, and in what order. Based on your Deep Diagnostic.',
    'Apa yang dibangun, memakai data apa, dan urutan pengerjaannya. Disusun dari hasil Deep Diagnostic Anda.')])
  const goal = text(objective?.primary_goal)
  if (goal) {
    const st: Style = { size: T.subhead, bold: true, tone: 'accent', leading: 1.4 }
    const h = r.height(goal, CW - COL, st) + 8
    r.need(h)
    r.line(ML, ML + CW, r.y, true)
    r.label(tr('Goal', 'Tujuan'), ML, r.y + 4.4, COL - 5)
    r.at(goal, ML + COL, r.y + 3.5, CW - COL, st)
    r.y += h + 3
  }
  const steps = modules.reduce((n, m) => n + (Array.isArray(m.steps) ? m.steps.length : 0), 0)
  const score = Number(summary?.ai_readiness_score)
  const months = Number(plan?.estimated_roi_months)
  r.tiles([
    ...(score > 0 ? [{ label: tr('Readiness score', 'Skor kesiapan'), value: String(Math.round(score)), note: sentence([tr('out of 100', 'dari 100'), text(summary?.maturity_level)]) }] : []),
    { label: tr('Workflows', 'Alur kerja'), value: String(modules.length), note: count(steps, 'step in total', 'steps in total', 'langkah seluruhnya') },
    ...(months > 0 ? [{ label: tr('Estimated payback', 'Perkiraan payback'), value: count(months, 'month', 'months', 'bulan'), note: tr('after launch', 'setelah berjalan') }] : []),
  ])
  const constraints = list(summary?.primary_constraints)
  if (constraints.length > 0) {
    r.subhead(tr('What holds the work back today', 'Kendala saat ini'))
    r.bullets(constraints)
  }
  const toc = { page: pdf.getCurrentPageInfo().pageNumber, y: r.y + 6 }

  // ── KPIs ──────────────────────────────────────────────────────────────────
  r.page()
  const kpis = (Array.isArray(objective?.kpi_targets) ? objective.kpi_targets : []).filter((k) => k?.metric)
  if (kpis.length > 0) {
    r.section(tr('Targets', 'Target'), 30)
    const full = [
      { title: 'KPI', w: 46, bold: true, of: (k: (typeof kpis)[number]) => text(k.metric) },
      { title: tr('Today', 'Sekarang'), w: 34, of: (k: (typeof kpis)[number]) => text(k.current) },
      { title: 'Target', w: 40, of: (k: (typeof kpis)[number]) => text(k.target) },
      { title: tr('What changes', 'Yang berubah'), w: 54, of: (k: (typeof kpis)[number]) => text(k.expected_impact) },
    ]
    // Older blueprints have no baseline or impact; an empty column is left out and its width shared.
    const used = full.filter((c) => kpis.some((k) => c.of(k)))
    const scale = CW / used.reduce((sum, c) => sum + c.w, 0)
    r.table(used.map((c) => ({ ...c, w: c.w * scale })), kpis.map((k) => used.map((c) => c.of(k))))
  }

  // ── System ────────────────────────────────────────────────────────────────
  const layers = [
    { label: tr('Data sources', 'Sumber data'), lines: list(system?.data_sources) },
    { label: tr('Preparing the data', 'Pengolahan data'), lines: list(system?.processing_layers) },
    { label: tr('Deciding', 'Pengambilan keputusan'), lines: list(system?.decision_engine) },
    { label: tr('Acting', 'Eksekusi'), lines: list(system?.execution_layer) },
    { label: tr('Stored data', 'Penyimpanan data'), lines: list(system?.memory_layer) },
  ].filter((l) => l.lines.length > 0)
  if (layers.length > 0) {
    r.section(tr('How the system works', 'Cara kerja sistem'), 40, [tr('From incoming data to the action taken.', 'Dari data masuk sampai tindakan dijalankan.')])
    r.facts(layers)
  }

  // ── Workflows ─────────────────────────────────────────────────────────────
  if (modules.length > 0) {
    const title: Style = { size: T.subhead, bold: true, leading: 1.3 }
    const typeW = 34
    const numW = 12
    const actionW = CW - numW - typeW
    const headH = (name: string) => r.height(name, CW - COL, title) + 6
    const stepH = (action: string) => r.height(action, actionW) + 3.4
    const views = modules.map((m) => ({
      name: text(m.name),
      trigger: text(m.trigger),
      tools: list(m.integrations_required ?? []).join(', '),
      steps: (Array.isArray(m.steps) ? m.steps : []).map((s) => (typeof s === 'string'
        ? { type: '', human: false, action: text(s) }
        : { type: STEP_NAMES[s?.type]?.[id ? 1 : 0] ?? text(s?.type).replace(/_/g, ' '), human: s?.type === 'human_review', action: text(s?.action) })),
    }))
    const metaH = (v: string) => (v ? r.height(v, CW - COL) + 3.4 : 0)
    // A workflow stays on one page, unless it is so long that this would leave half a page empty.
    const openH = (v: (typeof views)[number]) => {
      const head = headH(v.name) + metaH(v.trigger) + metaH(v.tools)
      const all = head + v.steps.reduce((sum, s) => sum + stepH(s.action), 0)
      return all <= 115 ? all : head + (v.steps[0] ? stepH(v.steps[0].action) : 0) + 4
    }
    r.section(tr('Workflows', 'Alur kerja'), openH(views[0]), [tr('Build them in this order.', 'Bangun sesuai urutan ini.')])
    views.forEach((v, i) => {
      if (i > 0) r.gap(8)
      r.need(openH(v))
      r.line(ML, ML + CW, r.y, true)
      r.label(`${tr('Workflow', 'Alur kerja')} ${i + 1} / ${views.length}`, ML, r.y + 4, COL - 5)
      r.at(v.name, ML + COL, r.y + 3, CW - COL, title)
      r.y += headH(v.name)
      const meta = [{ label: tr('Starts when', 'Dimulai saat'), lines: [v.trigger] }, { label: tr('Connects to', 'Terhubung ke'), lines: [v.tools] }].filter((m) => m.lines[0])
      for (const m of meta) {
        r.line(ML, ML + CW, r.y)
        r.label(m.label, ML, r.y + 2.3, COL - 5)
        r.at(m.lines[0], ML + COL, r.y + 1.7, CW - COL)
        r.y += metaH(m.lines[0])
      }
      v.steps.forEach((s, n) => {
        const h = stepH(s.action)
        r.need(h)
        r.line(ML, ML + CW, r.y)
        r.label(String(n + 1).padStart(2, '0'), ML, r.y + 2.3, numW)
        r.label(s.type, ML + numW, r.y + 2.3, typeW - 3, { bold: s.human, tone: s.human ? 'accent' : 'ink' })
        r.at(s.action, ML + numW + typeW, r.y + 1.7, actionW)
        r.y += h
      })
      r.line(ML, ML + CW, r.y)
    })
    r.y += 3
  }

  // ── Risks ─────────────────────────────────────────────────────────────────
  const risks = [
    { title: tr('Data', 'Data'), items: list(risk?.data_risks ?? []) },
    { title: tr('Operations', 'Operasional'), items: list(risk?.operational_risks ?? []) },
  ].filter((g) => g.items.length > 0)
  const mitigations = list(risk?.mitigation_strategies ?? [])
  if (risks.length > 0) {
    r.section(tr('Risks', 'Risiko'), 30)
    r.facts(risks.map((g) => ({ label: g.title, lines: g.items })))
    if (mitigations.length > 0) {
      r.subhead(tr('How to reduce them', 'Cara menguranginya'))
      r.bullets(mitigations)
    }
  } else {
    r.section(tr('Risks', 'Risiko'), 0, [tr('The diagnostic did not find a risk for this plan.', 'Diagnostik tidak menemukan risiko untuk rencana ini.')])
  }

  // ── Rollout ───────────────────────────────────────────────────────────────
  // Older blueprints list workflow ids here instead of names.
  const nameOf = (ref: string) => text(modules.find((m) => m.workflow_id === ref)?.name) || ref
  const waves = (Array.isArray(plan?.waves) ? plan.waves : []).filter((w) => w?.name)
  const lead = [text(plan?.estimated_impact)].filter(Boolean)
  if (waves.length > 0 || lead.length > 0) {
    r.section(tr('Rollout', 'Tahap penerapan'), 40, lead)
    r.facts(waves.map((w, i) => ({
      label: `${tr('Wave', 'Tahap')} ${i + 1}`,
      leadBold: true,
      lines: [text(w.name), list(w.included_workflows ?? []).map(nameOf).join(', '), text(w.notes)].filter(Boolean),
    })))
  }
  r.need(12)
  drawPoweredByAether(pdf, ML, r.y + 9, 'dark', locale)

  await r.finish(reportCode('TBP', date), sentence([company, versionLabel]), toc)
  return pdf
}

export async function exportBlueprintPDF(blueprint: BlueprintV1, versionLabel: string, locale: Locale = 'en') {
  const pdf = await buildBlueprintPdf(blueprint, versionLabel, locale)
  const name = (blueprint.organization?.name || 'Company').replace(/[^a-zA-Z0-9-_]/g, '-').replace(/-+/g, '-').slice(0, 40)
  const day = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' })
  pdf.save(`Aivory-Blueprint-${name}-${versionLabel}-${day}.pdf`)
}
