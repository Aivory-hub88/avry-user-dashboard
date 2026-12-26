/**
 * Deep Diagnostic report, PDF. The wording lives in lib/diagnosticReportText.ts; this file only lays it out.
 *
 * A section with nothing to show is left out, and a missing input is named once instead of printing dashes.
 */
import type jsPDF from 'jspdf'
import type { DiagnosticContext, RankedOpportunity } from '@/types/diagnostic'
import { CW, F, FB, INK, ML, drawPoweredByAether, hexToRgb, setC } from '@/lib/pdfExport'
import { COL, GREEN, LEVEL, MONO, SOFT, T, TEXT_W, type Row, type Style, reportCode, startReport } from '@/lib/pdfReport'
import { RING, RING_PALETTE } from '@/lib/scoreRingPalette'
import { withoutTeamDependentFigures } from '@/lib/teamDependentFigures'
import { selectSoftwareForContext, formatPick, aivoryIntegrationLabel } from '@/lib/softwareCatalog'
import { getRate } from '@/lib/liveRates'
import { formatLocalAmount, netPaybackNotReachedLabel, type CurrencyCode } from '@/lib/resultFormatters'
import { buildRequiredInvestmentView, isRequiredBasis } from '@/lib/requiredInvestmentView'
import { buildCapacityValueView } from '@/lib/capacityValueView'
import { buildPlanComparison } from '@/lib/planComparison'
import { getRoiHorizonYears, npvLabel, roiLabel } from '@/lib/roiHorizon'
import { formatRoi } from '@/lib/roiDisplay'
import { hasRunningCost } from '@/lib/runningCost'
import { formatVsMedian, getIndustryBenchmark } from '@/lib/industryBenchmarks'
import { fmtGap, humanizeRiskSource, maturityLevelLabel } from '@/lib/readinessNarrative'
import {
  type Locale, agentSentence, contextRows, firstSteps, fmtDuration, fmtInt, improvementView, joinList, midSentence,
  missingFigureInputs, opportunityMeta, plain, scoreRows, scoreSentences, termsNote, unpricedSentence,
} from '@/lib/diagnosticReportText'

/** Opportunity text stays clear of the amount column. */
const OPP_W = 126

/** The ring of the result page on white paper: one ring of ticks per area, outermost first, score and level inside. */
function scoreRing(pdf: jsPDF, cx: number, cy: number, radius: number, score: number, level: string, areas: number[]) {
  const k = radius / (RING.outerRadius + RING.tickLength / 2)
  pdf.setLineCap('round')
  pdf.setLineWidth(RING.tickWidth * k)
  areas.forEach((value, i) => {
    const rad = RING.outerRadius - i * RING.step
    const count = Math.round((2 * Math.PI * rad) / RING.tickPitch)
    const lit = Math.round(Math.max(0, Math.min(100, value)) / 100 * count)
    const [from, to] = RING_PALETTE[i % RING_PALETTE.length].map(hexToRgb)
    for (let t = 0; t < count; t++) {
      const a = (t / count) * Math.PI * 2 - Math.PI / 2
      const [cos, sin] = [Math.cos(a), Math.sin(a)]
      if (t < lit) {
        // Same diagonal sweep as on screen, stopped halfway: the light end would vanish on white.
        const mix = ((cos + sin) / Math.SQRT2 + 1) / 4
        pdf.setDrawColor(...(from.map((v, n) => Math.round(v + (to[n] - v) * mix)) as [number, number, number]))
      } else setC(pdf, '#d9d8d2', 'draw')
      const [r1, r2] = [(rad - RING.tickLength / 2) * k, (rad + RING.tickLength / 2) * k]
      pdf.line(cx + r1 * cos, cy + r1 * sin, cx + r2 * cos, cy + r2 * sin)
    }
  })
  pdf.setLineCap('butt')
  setC(pdf, INK, 'text')
  pdf.setFont(FB(), 'bold')
  pdf.setFontSize(24)
  pdf.text(String(Math.round(score)), cx, cy - 1, { align: 'center' })
  pdf.setFontSize(8)
  const chipW = pdf.getTextWidth(level) + 3.6
  setC(pdf, '#e4e3dd', 'fill')
  pdf.roundedRect(cx - chipW / 2, cy + 1.6, chipW, 4.6, 2.3, 2.3, 'F')
  pdf.text(level, cx, cy + 4.9, { align: 'center' })
}

export async function buildDiagnosticReportPdf(
  stored: DiagnosticContext,
  aiAnalysis: Record<string, any> | null | undefined,
  locale: Locale = 'en',
): Promise<jsPDF> {
  const context = withoutTeamDependentFigures(stored)
  const id = locale === 'id'
  const tr = (en: string, idn: string) => (id ? idn : en)
  const c = context.calculations
  const legacy = c as any
  const q = context.quantitative
  const opportunities = (id && context.opportunitiesId) || context.opportunities || []
  const risks = (id && context.risksId) || context.risks || []
  const improvements = (id && context.roomForImprovementId) || context.roomForImprovement || []
  const drivers = (id && context.scoreDriversId) || context.scoreDrivers
  const currency = (context.currency || 'USD') as CurrencyCode
  const money = (v: number) => formatLocalAmount(v, currency, locale)
  const company = context.company || tr('Your organisation', 'Organisasi Anda')
  const years = getRoiHorizonYears(c)
  const required = isRequiredBasis(c as never)

  const savings = c.totalAnnualSavingsLocal ?? c.totalAnnualSavingsIDR ?? null
  const hasValue = savings != null && savings > 0
  const investment = c.assumedBudgetMidpointLocal ?? null
  const payback = fmtDuration(c.paybackMonths, locale, years)
  const automations = opportunities.filter((o) => !o.trainingTracks)
  const training = opportunities.find((o) => o.trainingTracks?.length)

  const r = await startReport(tr('Business Operation\nAssessment\nReport', 'Laporan Analisis\nOperasional\nBisnis'), context.company, new Date(context.submittedAt), locale)
  const { pdf } = r

  // ── Summary ───────────────────────────────────────────────────────────────
  r.section(tr('Summary', 'Ringkasan'))

  const tiles = [
    q.totalManualHoursWeekly != null && {
      label: tr('Manual work', 'Kerja manual'), value: tr(`${fmtInt(q.totalManualHoursWeekly, locale)} hours`, `${fmtInt(q.totalManualHoursWeekly, locale)} jam`), note: stored.teamSizeNeeded ? tr('per person per week', 'per orang per minggu') : tr('per week', 'per minggu'),
    },
    hasValue && { label: tr('Estimated value', 'Perkiraan value'), value: money(savings!), note: tr('per year', 'per tahun') },
    hasValue && investment != null && {
      label: required ? tr('Investment', 'Investasi') : tr('Your budget', 'Anggaran Anda'), value: money(investment),
      note: payback ? `payback ${payback}` : tr('year 1', 'tahun pertama'),
    },
  ].filter(Boolean) as { label: string; value: string; note: string }[]
  // Ring on the left, what the score means on the right.
  const top = r.y
  const benchmark = getIndustryBenchmark(context.qualitative.industry)
  const areas = scoreRows(context, locale)
  const ringR = 28
  scoreRing(pdf, ML + ringR, top + ringR, ringR, context.scores.composite, maturityLevelLabel(context.scores.maturityLevel, locale), areas.map((a) => a.score))
  const vsMedian = benchmark ? formatVsMedian(context.scores.composite, benchmark.composite, locale) : null
  if (vsMedian) {
    pdf.setFont(F(), 'normal')
    pdf.setFontSize(8)
    setC(pdf, SOFT, 'text')
    pdf.text(vsMedian, ML + ringR, top + ringR * 2 + 5, { align: 'center' })
  }
  const missing = missingFigureInputs(context, locale)
  const intro = [scoreSentences(context, company, locale)]
  if (hasValue && c.hoursReclaimedPerYear) {
    intro.push(tr(
      `If the ${fmtGap(q.targetAutomationPct ?? 0, locale)} automation target is reached, about ${fmtInt(c.hoursReclaimedPerYear, locale)} hours a year no longer need to be done by hand. At the hourly cost used in this report that is worth ${money(savings!)} a year.`,
      `Jika target otomasi ${fmtGap(q.targetAutomationPct ?? 0, locale)} tercapai, sekitar ${fmtInt(c.hoursReclaimedPerYear, locale)} jam per tahun tidak perlu lagi dikerjakan manual. Dengan biaya per jam yang dipakai di laporan ini, itu setara ${money(savings!)} per tahun.`))
  } else if (missing.length > 0 && !c.noAutomationGap) {
    intro.push(tr(
      `Value and payback are not calculated because these answers are missing: ${joinList(missing, locale)}.`,
      `Value dan payback belum dihitung karena jawaban ini belum diisi: ${joinList(missing, locale)}.`))
  }
  const introX = ML + ringR * 2 + 12
  const introW = CW - ringR * 2 - 12
  const legendRow = 5.4
  const legendH = Math.ceil(areas.length / 2) * legendRow
  const introH = intro.reduce((sum, p) => sum + r.height(p, introW) + 3, 0) + 2 + legendH
  // Centred on the ring, unless the text is taller than it.
  let iy = top + Math.max(0, ringR - introH / 2)
  for (const p of intro) iy += r.at(p, introX, iy, introW) + 3
  iy += 2
  const legendW = (introW - 8) / 2
  areas.forEach((a, i) => {
    const x = introX + (i % 2) * (legendW + 8)
    const y = iy + Math.floor(i / 2) * legendRow
    setC(pdf, RING_PALETTE[i % RING_PALETTE.length][0], 'fill')
    pdf.rect(x, y + 1.2, 2.2, 2.2, 'F')
    r.label(a.label, x + 4.5, y + 0.6, legendW - 14)
    r.at(String(a.score), x + legendW - 10, y, 10, { size: T.small, bold: true, align: 'right' })
  })
  r.y = Math.max(top + ringR * 2 + 12, iy + legendH + 5)

  if (tiles.length > 0) r.tiles(tiles)

  const steps = firstSteps(context, improvements, opportunities, locale)
  if (steps.length > 0) {
    r.subhead(tr('What to do first', 'Yang dikerjakan lebih dulu'))
    r.steps(steps, tr('Step', 'Langkah'))
  }
  const tocPage = pdf.getCurrentPageInfo().pageNumber
  const tocY = r.y + 8

  // ── Scores ────────────────────────────────────────────────────────────────
  r.page()
  r.section(tr('Readiness score', 'Skor kesiapan'), 40, [tr(
    'Each area is scored from 0 to 100. The right column lists the answers that raised (+) or lowered (-) the score.',
    'Tiap area dinilai dari 0 sampai 100. Kolom kanan berisi jawaban yang menaikkan (+) atau menurunkan (-) skor.')])
  const barW = 80
  const dx = ML + barW + 10
  const dw = CW - barW - 10
  for (const row of areas) {
    const items = (drivers?.[row.dimension] ?? []).slice(0, 3).map((d) => ({ sign: d.direction === 'raised' ? '+' : '-', label: plain(d.label, locale) }))
    const h = Math.max(19, items.reduce((s, d) => s + r.height(d.label, dw - 5, { size: T.small }) + 0.6, 0) + 5)
    r.need(h)
    r.rule()
    const y = r.y + 2.5
    r.at(row.label, ML, y + 1.2, barW - 20, { size: T.item, bold: true })
    r.at(String(row.score), ML + barW - 20, y, 20, { size: 15, bold: true, align: 'right', leading: 1.2 })
    const by = y + 8.8
    r.meter(ML, by, barW, 4, row.score)
    const median = benchmark?.[row.dimension]?.median
    if (median != null) {
      const mx = ML + barW * median / 100
      setC(pdf, GREEN, 'fill')
      pdf.triangle(mx - 1.2, by - 2.1, mx + 1.2, by - 2.1, mx, by - 0.3, 'F')
    }
    let ly = y + 0.6
    for (const d of items) {
      r.at(d.sign, dx, ly, 4, { size: T.small, tone: d.sign === '+' ? 'accent' : 'negative' })
      ly += r.at(d.label, dx + 5, ly, dw - 5, { size: T.small }) + 0.6
    }
    r.y += h
  }
  r.rule()
  r.y += 3
  if (benchmark) {
    r.text(tr(
      'The triangle above each bar is the industry median. It is an estimate from Aivory\'s own model, not survey data.',
      'Segitiga di atas tiap bar adalah median industri. Angkanya perkiraan dari model Aivory, bukan hasil survei.'), { size: T.small, tone: 'soft' })
  }

  // ── What the client told us ───────────────────────────────────────────────
  const ctx = contextRows(context, locale)
  if (ctx.rows.length > 0) {
    r.section(tr('Your answers', 'Jawaban Anda'))
    r.facts(ctx.rows)
    if (ctx.missing.length > 0) {
      const list = joinList(ctx.missing.map(midSentence), locale)
      r.text(tr(`Not answered: ${list}.`, `Belum diisi: ${list}.`), { size: T.small, tone: 'soft' })
    }
  }

  // ── AI reading of the answers ─────────────────────────────────────────────
  if (aiAnalysis && typeof aiAnalysis === 'object') {
    const summary = [aiAnalysis.narrative_summary, aiAnalysis.narrative, aiAnalysis.summary].find((v) => typeof v === 'string' && v.trim())
    const list = (v: unknown) => (Array.isArray(v) ? v.slice(0, 5).map((s) => plain(String(s), locale)).filter(Boolean) : [])
    const groups = [
      { label: tr('Strengths', 'Kekuatan'), lines: list(aiAnalysis.strengths) },
      { label: tr('Constraints', 'Kendala'), lines: list(aiAnalysis.primary_constraints ?? aiAnalysis.blockers) },
      { label: tr('Opportunities', 'Peluang'), lines: list(aiAnalysis.automation_opportunities ?? aiAnalysis.opportunities) },
      { label: tr('Suggested next step', 'Saran langkah berikutnya'), lines: list([aiAnalysis.recommended_next_step].filter((v) => typeof v === 'string')) },
    ].filter((g) => g.lines.length > 0)
    if (summary || groups.length > 0) {
      r.section(tr('AI analysis', 'Analisis AI'), 40, [
        tr('Written by an AI model from your answers. It does not affect the scores or the figures.', 'Ditulis model AI dari jawaban Anda. Bagian ini tidak memengaruhi skor maupun angka.')
        + (id && !aiAnalysis.isTranslatedId ? ' Teksnya masih berbahasa Inggris.' : '')])
      if (summary) r.text(plain(String(summary), locale), { after: 5 })
      if (groups.length > 0) r.facts(groups)
    }
  }

  // ── Opportunities ─────────────────────────────────────────────────────────
  if (automations.length > 0) {
    r.section(tr('Automation opportunities', 'Peluang otomasi'), 34, [automations.some((o) => o.estimatedSavingsLocal != null)
      ? tr('Largest impact first. The amounts split the total yearly value by impact; they are not measured per process.', 'Diurutkan dari dampak terbesar. Angkanya membagi total value per tahun menurut bobot dampak, bukan hasil pengukuran per proses.')
      : tr('Largest impact first.', 'Diurutkan dari dampak terbesar.')])
    const draw = (o: RankedOpportunity) => {
      const amount = o.estimatedSavingsLocal != null ? money(o.estimatedSavingsLocal) : ''
      const tw = amount ? CW - 64 : CW
      const paras = [
        opportunityMeta(o, locale),
        o.prerequisites?.length ? tr(`Needed first: ${o.prerequisites.join(', ')}.`, `Yang dibutuhkan dulu: ${o.prerequisites.join(', ')}.`) : null,
        agentSentence(o, locale),
      ].filter(Boolean) as string[]
      const h = r.height(o.title, tw, { size: T.item, bold: true }) + paras.reduce((s, p) => s + r.height(p, OPP_W) + 0.8, 0) + 7
      r.need(h)
      r.rule()
      let y = r.y + 3
      if (amount) {
        r.at(amount, ML + CW - 62, y - 0.8, 62, { size: 14, bold: true, align: 'right', leading: 1.2 })
        r.label(tr('a year', 'per tahun'), ML + CW - 62, y + 5.6, 62, { align: 'right' })
      }
      y += r.at(o.title, ML, y, tw, { size: T.item, bold: true }) + 0.6
      paras.forEach((p) => { y += r.at(p, ML, y, OPP_W) + 0.8 })
      r.y += h
    }
    automations.forEach(draw)
    r.rule()
    r.y += 3
  }

  if (training?.trainingTracks?.length) {
    r.subhead(tr('Training to go with it', 'Pelatihan pendukung'), 30)
    r.facts(training.trainingTracks.map((t) => ({
      label: t.audience,
      leadBold: true,
      lines: [
        plain(t.headline, locale),
        ...t.topics.map((x) => plain(x, locale)),
        t.tools.length ? `${tr('Tools', 'Alat')}: ${t.tools.join(', ')}` : '',
      ].filter(Boolean),
    })))
  }

  // ── Software ──────────────────────────────────────────────────────────────
  const picks = selectSoftwareForContext(context as never, opportunities.map((o) => o.title), currency)
  if (picks.length > 0) {
    r.section(tr('Software that fits', 'Software yang cocok'))
    const rate = getRate(currency)
    const [wName, wPrice, g] = [48, 44, 5]
    const wReason = CW - wName - wPrice - g * 2
    const priceNote = tr(
      'Public entry prices, without implementation cost. A price per user, employee or outlet has to be multiplied by your own number. Check the vendor\'s current price before buying.',
      'Harga mulai dari daftar harga publik, belum termasuk biaya implementasi. Harga per pengguna, karyawan, atau outlet perlu dikalikan dengan jumlah Anda sendiri. Cek harga terbaru di vendor sebelum membeli.')
    r.columns([
      { text: 'Software', x: ML, w: wName },
      { text: tr('What it does', 'Kegunaan'), x: ML + wName + g, w: wReason },
      { text: tr('Starting price', 'Harga mulai'), x: ML + CW - wPrice, w: wPrice, align: 'right' },
    ])
    for (const p of picks) {
      const category = id ? p.category.id : p.category.en
      const reason = plain(id ? p.reason.id : p.reason.en, locale)
      const price = formatPick(p, currency, rate, locale).replace(/^~\s*/, '')
        .replace(/\/(pengguna|karyawan|outlet|user|employee)\/(bln|mo)$/, (_m, unit) => tr(` per ${unit} a month`, ` per ${unit} per bulan`))
        .replace(/\/(bln|mo)\b/, tr(' a month', ' per bulan'))
      const url = p.vendorUrl.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')
      const note = p.aivoryIntegration ? `${url}  ·  ${aivoryIntegrationLabel(locale)}` : url
      const small: Style = { size: T.small }
      const h = Math.max(
        r.height(p.name, wName, { bold: true }) + r.height(category.toUpperCase(), wName, MONO) + 0.6,
        r.height(reason, wReason) + r.height(note, wReason, small),
        r.height(price, wPrice),
      ) + 5
      r.need(h + (p === picks[picks.length - 1] ? 3 + r.height(priceNote, TEXT_W, small) : 0))
      r.rule()
      const y = r.y + 2.2
      const nh = r.at(p.name, ML, y, wName, { bold: true })
      r.label(category, ML, y + nh + 0.6, wName)
      const rh = r.at(reason, ML + wName + g, y, wReason)
      r.at(note, ML + wName + g, y + rh, wReason, { ...small, tone: 'soft' })
      r.at(price, ML + CW - wPrice, y, wPrice, { align: 'right' })
      r.y += h
    }
    r.rule()
    r.y += 3
    r.text(priceNote, { size: T.small, tone: 'soft' })
  }

  // ── Money ─────────────────────────────────────────────────────────────────
  const localTitles = Object.fromEntries((context.opportunities ?? []).map((o) => [o.title, opportunities.find((x) => x.id === o.id)?.title ?? o.title]))
  const investmentView = buildRequiredInvestmentView(c as never, money, locale, localTitles)
  const bands = (stored.teamSizeNeeded?.bands ?? []).filter((b) => b.annualSavingsLocal != null && b.annualSavingsLocal > 0)
  const showInvestment = investmentView && !stored.teamSizeNeeded
  if (hasValue || bands.length > 0 || showInvestment || missing.length > 0 || c.noAutomationGap) {
    const lead: string[] = []
    if (c.noAutomationGap) {
      lead.push(tr(
        'Your automation target is the same as, or below, the current level. There is no additional saving to calculate. Raise the target to see an estimate.',
        'Target otomasi Anda sama dengan atau di bawah tingkat saat ini, jadi tidak ada penghematan tambahan yang bisa dihitung. Naikkan targetnya untuk melihat perkiraan.'))
    } else if (missing.length > 0) {
      lead.push(tr(`Missing: ${joinList(missing, locale)}. Fill this in and run the diagnostic again to get a complete estimate.`,
        `Data yang belum ada: ${joinList(missing, locale)}. Lengkapi lalu jalankan ulang diagnostik untuk mendapat perkiraan lengkap.`))
    }
    if (hasValue) {
      lead.push(tr(
        `All amounts are estimates for after the automation is running. Confidence: ${c.confidenceLevel}.`,
        `Semua angka adalah perkiraan setelah otomasi berjalan. Tingkat keyakinan: ${{ high: 'tinggi', medium: 'sedang', low: 'rendah' }[c.confidenceLevel] ?? c.confidenceLevel}.`))
      const mismatch = context.qualitative.budgetCurrencyMismatch
      const stated = c.statedBudgetLocal ?? c.assumedBudgetMidpointLocal
      if (mismatch && stated != null) {
        lead.push(tr(
          `You entered the budget in US dollars (${mismatch}). This report reads it as about ${money(stated)}.`,
          `Anda mengisi anggaran dalam dolar AS (${plain(String(mismatch), locale)}). Laporan ini membacanya sebagai sekitar ${money(stated)}.`))
      }
    }
    r.section(tr('Financial estimate', 'Perkiraan keuangan'), 50, lead)
    if (bands.length > 0) {
      r.subhead(tr('Yearly value by team size', 'Value per tahun menurut ukuran tim'))
      r.amounts(bands.map((b) => ({ label: `${b.label.replace('-', tr(' to ', ' sampai '))} ${tr('people', 'orang')}`, value: money(b.annualSavingsLocal!) })))
    }
    if (hasValue) {
      const value: Row[] = []
      const push = (label: string, v: number | null | undefined, strong = false) => {
        if (v != null && isFinite(v)) value.push({ label, value: money(v), strong, negative: v < 0 })
      }
      push(tr('Labour hours saved', 'Jam kerja yang dihemat'), c.annualLaborSavingsLocal ?? c.annualLaborSavingsIDR)
      push(tr('Process efficiency', 'Efisiensi proses'), c.annualProcessSavingsLocal ?? c.annualProcessSavingsIDR)
      push(tr('Total value per year', 'Total value per tahun'), savings, true)
      r.subhead(tr('Value', 'Value'))
      r.amounts(value)
    }

    if (showInvestment) {
      r.subhead(tr('Investment', 'Investasi'), 30)
      r.amounts(investmentView.rows.map((x) => ({ label: plain(x.label, locale), value: x.value === money(0) ? tr('Free', 'Gratis') : x.value, strong: x.emphasis, negative: x.tone === 'bad' })), unpricedSentence(context, locale) ?? '')
    }

    if (hasValue && investment != null) {
      const result: Row[] = []
      const running = hasRunningCost(legacy)
      const npv = c.npvHorizonLocal ?? c.npv3YearLocal
      if (!required) result.push({ label: tr('Investment used: your full budget', 'Investasi yang dipakai: seluruh anggaran Anda'), value: money(investment) })
      if (running && c.annualOngoingCostLocal != null && !required) {
        result.push({ label: tr('Running cost per year', 'Biaya berjalan per tahun'), value: money(c.annualOngoingCostLocal) })
      }
      if (payback) result.push({ label: 'Payback', value: payback })
      if (running && c.headlineBasis !== 'net') {
        const net = netPaybackNotReachedLabel(legacy, locale, years) ?? fmtDuration(c.netPaybackMonths, locale, years)
        if (net) result.push({ label: tr('Payback after running cost', 'Payback setelah biaya berjalan'), value: net })
      }
      if (npv != null) result.push({ label: npvLabel(years, locale), value: money(npv), negative: npv < 0 })
      if (c.threeYearROIPercent != null) result.push({ label: roiLabel(years, locale), value: formatRoi(c.threeYearROIPercent, locale), negative: c.threeYearROIPercent < 0 })
      if (!required) result.push({ label: tr('Largest investment that pays back within 24 months', 'Investasi maksimal agar payback dalam 24 bulan'), value: money(savings! * 2) })
      r.subhead(tr('Result', 'Hasil'), 30)
      r.amounts(result, termsNote(years, Math.round((c.discountRate ?? 0.1) * 100), locale))
      if (c.threeYearROIPercent != null && c.threeYearROIPercent < 0) {
        r.text(tr(
          `The result is negative because ${years} years of value (${money(savings! * years)}) is less than the investment (${money(investment)}). Start with a smaller scope, or automate more hours for the same budget.`,
          `Hasilnya negatif karena value selama ${years} tahun (${money(savings! * years)}) lebih kecil dari investasinya (${money(investment)}). Mulai dari cakupan yang lebih kecil, atau otomasikan lebih banyak jam dengan anggaran yang sama.`))
      }

      const npvs = c.scenarioHorizonNPVLocal
      const rois = c.scenarioHorizonROI ?? c.scenarioThreeYearROI
      const keys = ['low', 'base', 'high'] as const
      if (keys.every((k) => (npvs?.[k] ?? rois?.[k]) != null)) {
        const eff = Math.round((c.efficiencyFactor ?? 0.75) * 100)
        const show = (k: (typeof keys)[number]) => (npvs?.[k] != null ? money(npvs[k]!) : formatRoi(rois![k], locale))
        const name = npvs?.base != null ? npvLabel(years, locale) : roiLabel(years, locale)
        r.subhead(tr(`${name} if automation works less or more well`, `${name} jika otomasi berjalan kurang atau lebih baik`), 24)
        r.amounts([
          { label: tr('Low: 50% of the hours are really saved', 'Rendah: 50% jam benar-benar terhemat'), value: show('low') },
          { label: tr(`Used in this report: ${eff}%`, `Dipakai di laporan ini: ${eff}%`), value: show('base'), strong: true },
          { label: tr('High: 90%', 'Tinggi: 90%'), value: show('high') },
        ])
      }
    }

    const capacity = hasValue ? buildCapacityValueView(c as never, money, locale) : null
    if (capacity) {
      r.subhead(tr('If your volume grows', 'Jika volume Anda tumbuh'), 40)
      r.text(tr(
        'The same automation absorbs part of the extra work, so fewer people need to be hired. This amount is separate from the figures above and only counts if the growth happens.',
        'Otomasi yang sama menyerap sebagian pekerjaan tambahan, jadi kebutuhan rekrutmen berkurang. Angka ini terpisah dari angka di atas dan hanya berlaku jika pertumbuhannya terjadi.'))
      // The last row of the shared view packs two sums into one value; the total alone is enough here.
      r.amounts(capacity.rows.map((x, i) => ({ label: plain(x.label, locale).replace('Total nilai', 'Total value'), value: x.value.replace(/ \([^)]*[+][^)]*\)$/, ''), strong: i === capacity.rows.length - 1 })))
    }

    if (hasValue && c.assumedHourlyRateLocal != null && c.hoursReclaimedPerYear != null) {
      const eff = Math.round((c.efficiencyFactor ?? 0.75) * 100)
      const rate = money(c.assumedHourlyRateLocal)
      const hours = fmtInt(c.hoursReclaimedPerYear, locale)
      const labour = c.annualLaborSavingsLocal ?? c.annualLaborSavingsIDR
      const process = c.annualProcessSavingsLocal ?? c.annualProcessSavingsIDR
      const benchmarkName = plain((id ? c.rateBenchmarkLabelId : c.rateBenchmarkLabel) ?? '', locale)
      const lines: { label: string; lines: string[] }[] = []
      if (q.totalManualHoursWeekly != null && q.currentAutomationPct != null && q.targetAutomationPct != null) {
        lines.push({
          label: tr('Hours saved', 'Jam yang dihemat'),
          lines: [`${fmtInt(q.totalManualHoursWeekly, locale)} ${tr('hours a week', 'jam per minggu')} × 52 × ${fmtGap(q.targetAutomationPct - q.currentAutomationPct, locale)} × ${eff}% = ${hours} ${tr('hours a year', 'jam per tahun')}`,
            tr(`${fmtGap(q.targetAutomationPct - q.currentAutomationPct, locale)} is the distance from today's automation to your target. ${eff}% is the share assumed to be really saved.`,
              `${fmtGap(q.targetAutomationPct - q.currentAutomationPct, locale)} adalah selisih otomasi saat ini dengan target Anda. ${eff}% adalah bagian yang diasumsikan benar-benar terhemat.`)],
        })
      }
      if (labour != null) lines.push({ label: tr('Labour', 'Tenaga kerja'), lines: [`${hours} ${tr('hours', 'jam')} × ${rate} = ${money(labour)}`] })
      if (process != null) lines.push({ label: tr('Process efficiency', 'Efisiensi proses'), lines: [tr(`Assumed at 20% of labour = ${money(process)}`, `Diasumsikan 20% dari tenaga kerja = ${money(process)}`)] })
      lines.push({
        label: tr('Cost per hour', 'Biaya per jam'),
        lines: [c.hourlyRateSource === 'user' ? tr(`${rate}, from your answer`, `${rate}, dari jawaban Anda`)
          : benchmarkName ? tr(`${rate}, based on ${benchmarkName}`, `${rate}, berdasarkan ${benchmarkName}`) : rate],
      })
      const fx = id ? c.fxAsOfId ?? c.fxAsOf : c.fxAsOf
      if (currency !== 'USD' && fx) lines.push({ label: tr('Exchange rate', 'Kurs'), lines: [tr(`As of ${fx}`, `Per ${fx}`)] })
      r.subhead(tr('How it is calculated', 'Cara menghitungnya'), 40)
      r.facts(lines)
    }
  }

  // ── Improvements ──────────────────────────────────────────────────────────
  if (improvements.length > 0) {
    // Before and after are two plain columns with an arrow in the gap.
    const gap = 14
    const colW = (CW - gap) / 2
    const title: Style = { size: T.item, bold: true }
    const items = improvements.map((item) => {
      const v = improvementView(item, context, locale)
      const h = r.height(v.title, CW - 44, title) + r.height(v.action, TEXT_W) + r.height('X', colW, MONO) + 2.4
        + Math.max(r.height(v.before, colW), r.height(v.after, colW)) + 10
      return { v, h, fill: LEVEL[item.priority] }
    })
    r.section(tr('What to improve', 'Yang perlu diperbaiki'), items[0].h)
    for (const { v, h, fill } of items) {
      r.need(h)
      r.rule()
      let y = r.y + 3
      r.tag(v.priority, ML + CW, y + 0.4, fill, 'right')
      y += r.at(v.title, ML, y, CW - 44, title) + 0.6
      y += r.at(v.action, ML, y, TEXT_W) + 2.6
      r.line(ML, ML + colW, y)
      r.line(ML + colW + gap, ML + CW, y)
      y += 1.6
      const lh = r.label(tr('Before', 'Sebelum'), ML, y, colW) + 0.8
      r.label('>', ML + colW + gap / 2 - 1, y, 6, { bold: true })
      r.label(tr('After', 'Setelah'), ML + colW + gap, y, colW, { bold: true, tone: 'accent' })
      r.at(v.before, ML, y + lh, colW)
      r.at(v.after, ML + colW + gap, y + lh, colW)
      r.y += h
    }
    r.rule()
    r.y += 3
  }

  // ── Risks ─────────────────────────────────────────────────────────────────
  if (risks.length > 0) {
    r.section(tr('Risks', 'Risiko'))
    const order = { HIGH: 0, MEDIUM: 1, LOW: 2 }
    const name = id ? { HIGH: 'Tinggi', MEDIUM: 'Sedang', LOW: 'Rendah' } : { HIGH: 'High', MEDIUM: 'Medium', LOW: 'Low' }
    for (const k of [...risks].sort((a, b) => order[a.severity] - order[b.severity])) {
      const text = plain(k.risk, locale).replace(/\.$/, '') + '.'
      const from = k.source ? tr(`From your answer on: ${humanizeRiskSource(k.source, locale)}`, `Dari jawaban tentang: ${humanizeRiskSource(k.source, locale)}`) : ''
      const h = r.height(text, CW - COL) + (from ? r.height(from, CW - COL, { size: T.small }) : 0) + 4.4
      r.need(h)
      r.rule()
      r.tag(name[k.severity], ML, r.y + 3, LEVEL[k.severity.toLowerCase() as keyof typeof LEVEL])
      const th = r.at(text, ML + COL, r.y + 2.2, CW - COL)
      if (from) r.at(from, ML + COL, r.y + 2.2 + th, CW - COL, { size: T.small, tone: 'soft' })
      r.y += h
    }
    r.rule()
    r.y += 3
  }

  // ── Next ──────────────────────────────────────────────────────────────────
  const agent = automations.find((o) => o.recommendedAgent)?.recommendedAgent
  const teamKnown = !!context.qualitative.companySize || q.fteCountInScope != null
  const plan = !stored.teamSizeNeeded && teamKnown
    ? buildPlanComparison(c as never, money, locale, { companySize: context.qualitative.companySize || null, fte: q.fteCountInScope ?? null })?.rows.find((x) => x.recommended)
    : null
  const next = [
    missing.length > 0 && !hasValue && {
      title: tr('Complete the missing answers', 'Lengkapi jawaban yang kurang'),
      body: tr(`Add ${joinList(missing, locale)}, then run the diagnostic again.`, `Isi ${joinList(missing, locale)}, lalu jalankan ulang diagnostik.`),
    },
    {
      title: tr('Create the Transformation Blueprint', 'Buat Transformation Blueprint'),
      body: tr('It lists the data sources, the agents and the order of the workflows, based on this report.', 'Isinya sumber data, agent yang dipakai, dan urutan alur kerja, berdasarkan laporan ini.'),
    },
    agent && {
      title: tr(`Deploy the ${agent.title} in Aivory`, `Jalankan ${agent.title} di Aivory`),
      body: plan
        ? tr(`Recommended plan: ${plan.name}. ${plan.who}. ${plan.price}.`, `Plan yang disarankan: ${plan.name}. ${plan.who}. ${plan.price}.`)
        : tr('Start with the first automation in this report.', 'Mulai dari otomasi pertama di laporan ini.'),
    },
    {
      title: tr('Go through this report with our team', 'Bahas laporan ini dengan tim kami'),
      body: tr('The session is free. Write to advisory@aivory.uk.', 'Sesinya gratis. Hubungi advisory@aivory.uk.'),
    },
  ].filter(Boolean) as { title: string; body: string }[]
  const nextSteps = next.map((s) => ({ title: s.title, body: plain(s.body, locale) }))
  // The closing section stays on one page, with the mark under it.
  r.section(tr('Next steps', 'Langkah berikutnya'), r.stepsHeight(nextSteps) + 12)
  r.steps(nextSteps, tr('Step', 'Langkah'))
  drawPoweredByAether(pdf, ML, r.y + 9, 'dark', locale)

  await r.finish(reportCode('BOA', new Date(context.submittedAt)), company, { page: tocPage, y: tocY })
  return pdf
}

/** Generates and downloads the report. Without a context, the one of the current session is used. */
export async function exportReportToPdf(
  companyName: string,
  context?: DiagnosticContext,
  aiAnalysis?: Record<string, any> | null,
  locale: Locale = 'en',
): Promise<void> {
  if (!context) {
    try {
      const raw = localStorage.getItem('aivory_diagnostic_context')
      if (raw) context = JSON.parse(raw) as DiagnosticContext
    } catch { /* handled below */ }
  }
  if (!context) throw new Error('No diagnostic context')
  const pdf = await buildDiagnosticReportPdf(context, aiAnalysis, locale)
  pdf.save(`Business_Operations_Analysis_${companyName.replace(/\s+/g, '_')}.pdf`)
}
