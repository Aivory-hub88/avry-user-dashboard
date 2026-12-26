import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { buildDiagnosticContext } from '@/services/deepDiagnostic'
import type { DiagnosticAnswers } from '@/types/diagnostic'
import { buildDiagnosticReportPdf } from './diagnosticReportPdf'
import { plain } from './diagnosticReportText'

// The fonts and images the browser fetches come from public/ here. With PDF_FONTS=0 the report falls back to
// Helvetica, which jsPDF writes as readable text, so the wording can be checked.
const realFetch = globalThis.fetch
let fonts = false
beforeAll(() => {
  vi.stubGlobal('fetch', async (url: string) => {
    if (!fonts) return new Response(null, { status: 404 })
    const file = String(url).split('?')[0].replace(/^.*?\/fonts\//, 'fonts/')
    return new Response(new Uint8Array(readFileSync(path.join(process.cwd(), 'public', file))))
  })
})
afterAll(() => { vi.stubGlobal('fetch', realFetch) })

const FULL = {
  companyName: 'PT Contoh Uji', operating_country: 'Indonesia', currency: 'IDR — Indonesian Rupiah (Rp)', industry: 'E-commerce / Retail',
  company_size: 'Small (11–50 employees)', annual_revenue: '$1M – $5M', primary_objective: 'Kurangi waktu kerja administrasi',
  quantified_goal: 'Yes, but not quantified (e.g., improve efficiency)', kpi_tracking: 'Manual reports', success_timeline: '6-12 months',
  volume_growth_12m: 'Up to 25%', data_centralization: 'Partially centralized across some systems', data_quality: 'Moderate quality, needs cleanup',
  process_documentation: '25-50%', workflow_standardization: 'Some standardization, mostly ad-hoc', system_integration: 'Some integration between key systems',
  automation_current: '10-25%', target_automation: '50-75%', manual_hours_per_person: '5-10 hours/person/week', fte_count: '16-50 FTEs',
  budget_allocated: 'No budget currently', budget_range: '$10k - $50k', leadership_alignment: 'Some interest, needs convincing',
  change_readiness: 'Cautious about change', compliance_requirements: ['GDPR'], risk_tolerance: 'Low - prefer proven solutions',
  data_residency: 'No specific requirements', ai_governance: 'No AI governance', internal_capability: 'No technical team',
  pain_points: 'Stok sering selisih, terutama di cabang\nPenagihan ke pelanggan masih manual\nLaporan bulanan dikumpulkan dari tiap cabang',
  pain_point_hours: 'Stok 20 jam; penagihan 12 jam; laporan 8 jam', manual_processes: 'Rekap order, report bulanan',
  priority_areas: ['Operations and logistics', 'Customer service/support', 'Sales and marketing'],
  preferred_approach: 'Hybrid approach (internal + external)', prior_ai_attempts: 'No — this is our first attempt', delay_consequence: 'Biaya admin naik',
} as unknown as DiagnosticAnswers

/** Everything required is answered; the optional team size (and with it the money) is not. */
const NO_TEAM = { ...FULL, fte_count: undefined, company_size: 'Prefer not to say', pain_point_hours: undefined, volume_growth_12m: undefined } as unknown as DiagnosticAnswers
const NO_HOURS = { ...FULL, manual_hours_per_person: undefined, pain_point_hours: undefined, volume_growth_12m: undefined, compliance_requirements: ['None'] } as unknown as DiagnosticAnswers

const AI = {
  isTranslatedId: true,
  narrative_summary: 'Tim menghabiskan banyak waktu untuk stok dan penagihan — keduanya memakai data yang sama.',
  strengths: ['Penjualan sudah tercatat di sistem kasir'],
  primary_constraints: ['Data stok tiap cabang memakai format berbeda'],
  automation_opportunities: ['Pencocokan stok harian', 'Pengingat tagihan 3–5 hari sebelum jatuh tempo'],
  recommended_next_step: 'Samakan format data stok di semua cabang.',
}

const CASES = {
  full_id: { answers: FULL, ai: AI, locale: 'id' },
  full_en: { answers: { ...FULL, companyName: 'Example Trading Ltd', currency: 'GBP — British Pound (£)', budget_range: '$10k - $50k', operating_country: 'United Kingdom', primary_objective: 'Reduce admin time', pain_points: 'Stock counts are often wrong\nInvoices are sent by hand', pain_point_hours: 'Stock 20 hours; invoices 12 hours', delay_consequence: 'Admin cost rises' }, ai: null, locale: 'en' },
  no_team_id: { answers: NO_TEAM, ai: null, locale: 'id' },
  no_hours_id: { answers: NO_HOURS, ai: null, locale: 'id' },
} as const

/** Readable text of a report drawn with the Helvetica fallback, one string per page. */
function pagesOf(pdf: Awaited<ReturnType<typeof buildDiagnosticReportPdf>>): string[] {
  const pages = (pdf.internal as unknown as { pages: string[][] }).pages.slice(1)
  return pages.map((ops) => [...ops.join('\n').matchAll(/\(((?:\\.|[^\\()])*)\)\s*(?:Tj|')/g)]
    .map((m) => m[1].replace(/\\([()\\])/g, '$1')).join(' '))
}

const render = (k: keyof typeof CASES) => {
  const c = CASES[k]
  return buildDiagnosticReportPdf(buildDiagnosticContext(c.answers as DiagnosticAnswers, { scenarioOnly: k !== 'no_team_id' }), c.ai, c.locale)
}

describe('Deep Diagnostic PDF', () => {
  for (const k of Object.keys(CASES) as (keyof typeof CASES)[]) {
    it(`${k}: no dashes, no empty placeholders, no recap boxes`, async () => {
      const pages = pagesOf(await render(k))
      const text = pages.join('\n')
      expect(text.length).toBeGreaterThan(1500)
      expect(text).not.toMatch(/[—–\u0096\u0097]/)
      expect(text).not.toMatch(/undefined|NaN|null|Infinity/)
      expect(text).not.toMatch(/WAWASAN EKSEKUTIF|EXECUTIVE INSIGHT|Belum diberikan|Not provided/)
      // Nothing but the two covers may be close to empty.
      for (const p of pages.slice(1, -1)) expect(p.length).toBeGreaterThan(250)
    })
  }

  it('keeps one problem per line together and shows the hours that were given', async () => {
    const text = pagesOf(await render('full_id')).join('\n')
    expect(text).toContain('Stok sering selisih, terutama di cabang (20 jam/minggu)')
  })

  it('shows the score ring value and a before/after for every improvement', async () => {
    const context = buildDiagnosticContext(FULL, { scenarioOnly: true })
    const text = pagesOf(await buildDiagnosticReportPdf(context, null, 'id')).join('\n')
    expect(text).toContain(`${Math.round(context.scores.composite)} vs median industri`)
    const n = context.roomForImprovement!.length
    expect(n).toBeGreaterThan(0)
    expect(text.match(/\bSEBELUM\b/g)).toHaveLength(n)
    expect(text.match(/\bSETELAH\b/g)).toHaveLength(n)
  })

  it('names the missing input instead of printing empty figures', async () => {
    const text = pagesOf(await render('no_team_id')).join('\n')
    expect(text).toContain('jumlah orang di tim')
    expect(text).toContain('per orang per minggu')
    expect(text).toContain('Value per tahun menurut ukuran tim')
    expect(text).not.toContain('Cara menghitungnya')
  })

  it('turns dashes in shared text into ranges and commas', () => {
    expect(plain('3–5 proses — mulai kecil', 'id')).toBe('3 hingga 5 proses, mulai kecil')
    expect(plain('75–100% done', 'en')).toBe('75 to 100% done')
  })

  it('embeds every font it uses', async () => {
    fonts = true
    const list = (await render('full_id')).getFontList()
    fonts = false
    expect(list.Manrope).toEqual(expect.arrayContaining(['normal', 'bold']))
    expect(list.GeistMono).toEqual(expect.arrayContaining(['normal', 'bold']))
  })

  // PDF_OUT=<dir> writes the reports with the real fonts, for checking the pages by eye.
  it.runIf(process.env.PDF_OUT)('writes sample files', async () => {
    fonts = true
    mkdirSync(process.env.PDF_OUT!, { recursive: true })
    for (const k of Object.keys(CASES) as (keyof typeof CASES)[]) {
      writeFileSync(path.join(process.env.PDF_OUT!, `${k}.pdf`), Buffer.from((await render(k)).output('arraybuffer')))
    }
    fonts = false
  })
})
