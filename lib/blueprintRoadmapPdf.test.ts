import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type jsPDF from 'jspdf'
import { buildBlueprintPdf } from './blueprintPdf'
import { buildRoadmapPdf, type RoadmapProgress } from './roadmapPdf'

// Without fonts the PDFs fall back to Helvetica, which jsPDF writes as readable text, so the wording can be checked.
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

const DATE = new Date(2026, 11, 26)
const step = (type: string, action: string) => ({ type, action })
const BLUEPRINT: any = {
  blueprint_id: 'BP-1', version: '1', status: 'draft',
  organization: { name: 'PT Contoh Uji', industry: 'Retail', size: 'sme' },
  diagnostic_summary: { ai_readiness_score: 50, maturity_level: 'Berkembang', primary_constraints: ['Data stok tersebar di beberapa spreadsheet', 'Belum ada tim teknis internal'] },
  strategic_objective: {
    primary_goal: 'Mengurangi pekerjaan manual pada stok, penagihan, dan laporan bulanan supaya tim cabang bisa fokus melayani pelanggan.',
    kpi_targets: [
      { metric: 'Tingkat otomasi', current: '17,5%', target: '62,5%', expected_impact: 'Sebagian besar pekerjaan berulang tidak lagi dikerjakan manual' },
      { metric: 'Penghematan per tahun', current: 'Rp 0', target: 'Rp 210.920.314', expected_impact: 'Biaya tenaga kerja untuk pekerjaan berulang berkurang' },
      { metric: 'Payback', current: 'Belum ada', target: '1–2 bulan', expected_impact: 'Investasi kembali pada tahun pertama' },
    ],
  },
  system_architecture: {
    data_sources: ['Catatan penjualan dari sistem kasir', 'Data stok tiap cabang', 'Daftar tagihan pelanggan'],
    processing_layers: ['Validasi format data stok', 'Pencocokan pembayaran dengan tagihan'],
    decision_engine: 'Tagihan dan selisih stok diurutkan menurut nilai dan umur — yang terbesar ditangani lebih dulu.',
    memory_layer: 'Riwayat keputusan dan koreksi disimpan supaya bisa ditelusuri.',
    execution_layer: ['Pengingat tagihan lewat WhatsApp', 'Laporan bulanan otomatis'],
  },
  workflow_modules: ['Pencocokan stok harian', 'Pengingat tagihan', 'Laporan bulanan', 'Tiket layanan pelanggan'].map((name, i) => ({
    workflow_id: `WF_${i + 1}`, name, trigger: 'Setiap hari pukul 07.00, atau saat ada transaksi baru di sistem kasir',
    steps: [
      step('ingestion', 'Mengambil data transaksi dan stok terbaru dari semua cabang'),
      step('ai_processing', 'Membandingkan catatan stok dengan penjualan, lalu menandai selisih yang tidak wajar beserta kemungkinan penyebabnya'),
      step('decision', 'Memisahkan selisih kecil dari selisih yang perlu ditindaklanjuti'),
      step('human_review', 'Kepala cabang memeriksa dan menyetujui koreksi'),
      step('notification', 'Mengirim ringkasan ke kanal operasional'),
    ],
    integrations_required: ['Google Sheets', 'WhatsApp', 'Slack'],
  })),
  risk_assessment: {
    data_risks: ['Format data stok berbeda di tiap cabang'],
    operational_risks: ['Belum ada anggaran khusus untuk otomasi', 'Dukungan Executive belum penuh'],
    mitigation_strategies: ['Samakan format data sebelum alur pertama berjalan', 'Tunjukkan hasil alur pertama sebelum meminta anggaran lebih besar'],
  },
  deployment_plan: {
    phase: 'Fase 1', estimated_impact: 'Sekitar 4.344 jam kerja manual per tahun bisa dialihkan.', estimated_roi_months: 1,
    waves: [
      { name: 'Fondasi data', included_workflows: ['WF_1'], notes: 'Mulai dari satu cabang.' },
      { name: 'Penagihan dan laporan', included_workflows: ['Pengingat tagihan', 'Laporan bulanan'], notes: 'Jalankan setelah data stok rapi.' },
      { name: 'Layanan pelanggan', included_workflows: ['Tiket layanan pelanggan'], notes: '' },
    ],
  },
}
const EN: any = {
  ...BLUEPRINT, organization: { name: 'Example Trading Ltd' },
  strategic_objective: { primary_goal: 'Reduce manual work in stock, invoicing and monthly reporting.', kpi_targets: [{ metric: 'Automation rate', target: '62.5%' }] },
  risk_assessment: { data_risks: [], operational_risks: [], mitigation_strategies: [] },
}

const phase = (n: number, name: string, timeframe: string) => ({
  id: `p${n}`, name, timeframe, description: 'Rapikan data stok dan jalankan alur pertama di satu cabang sebelum diperluas.',
  milestones: [1, 2, 3, 4].map((m) => ({ id: `m${m}`, title: ['Samakan format data stok', 'Tunjuk penanggung jawab otomasi', 'Jalankan alur pertama di satu cabang', 'Tinjau hasil bersama kepala cabang'][m - 1], description: m === 4 ? '' : 'Pakai satu format untuk semua cabang dan periksa saat data dimasukkan.' })),
  kpis: [{ id: `k${n}1`, label: 'Alur kerja yang berjalan', target: '5' }, { id: `k${n}2`, label: 'Tingkat otomasi', target: '60%' }, { id: `k${n}3`, label: 'Jam kerja manual yang dihemat per minggu', target: 'Perlu dikonfirmasi' }],
})
const ROADMAP: any = { id: 'r', title: 'Roadmap', createdAt: '2026-12-26', phases: [phase(1, 'Fondasi data', 'Bulan 1–3'), phase(2, 'Penagihan dan laporan', 'Bulan 4–6'), phase(3, 'Perluasan ke semua cabang', 'Bulan 7–12')] }
const PROGRESS: RoadmapProgress = { checked: { p1: { m1: true, m2: true, m3: true, m4: true, gone: true }, p2: { m1: true } }, actuals: { k11: '5', k12: '35%', k21: '1' }, completes: { p1: true } }
const EMPTY: RoadmapProgress = { checked: {}, actuals: {}, completes: {} }

const CASES: Record<string, () => Promise<jsPDF>> = {
  blueprint_id: () => buildBlueprintPdf(BLUEPRINT, 'v2', 'id', DATE),
  blueprint_en: () => buildBlueprintPdf(EN, 'v1', 'en', DATE),
  blueprint_bare: () => buildBlueprintPdf({ workflow_modules: [{ name: 'Only a name' }] } as any, 'Draft', 'en', DATE),
  roadmap_id: () => buildRoadmapPdf(ROADMAP, PROGRESS, 'id', 'PT Contoh Uji', DATE),
  roadmap_en: () => buildRoadmapPdf(ROADMAP, EMPTY, 'en', undefined, DATE),
}
const read = (pdf: jsPDF) => [...pdf.output().matchAll(/\((.*?)\) Tj/g)].map((m) => m[1].replace(/\\(.)/g, '$1')).join('\n')

describe('Blueprint and Roadmap PDFs', () => {
  it.each(Object.keys(CASES))('%s has no dashes, undefined or raw ids', async (k) => {
    const text = read(await CASES[k]())
    expect(text).not.toMatch(/[—–]|undefined|\bnull\b|\bNaN\b|\[object|human_review|ai_processing|WF_\d/)
  })

  it('names the workflows of a wave, also when the wave lists ids', async () => {
    expect(read(await CASES.blueprint_id()).match(/Pencocokan stok harian/g)).toHaveLength(2)
  })

  it('leaves out KPI columns nobody filled in', async () => {
    const text = read(await CASES.blueprint_en())
    expect(text).toContain('62.5%')
    expect(text).not.toContain('WHAT CHANGES')
  })

  it('counts only milestones that still exist', async () => {
    const text = read(await CASES.roadmap_id())
    expect(text).toContain('5 dari 12')
    expect(text).toContain('42%')
    expect(text.match(/FASE SELESAI/g)).toHaveLength(1)
  })

  // PDF_OUT=<dir> writes the files with the real fonts, for checking the pages by eye.
  it.runIf(process.env.PDF_OUT)('writes sample files', async () => {
    fonts = true
    mkdirSync(process.env.PDF_OUT!, { recursive: true })
    for (const k of Object.keys(CASES)) writeFileSync(path.join(process.env.PDF_OUT!, `${k}.pdf`), Buffer.from((await CASES[k]()).output('arraybuffer')))
    fonts = false
  }, 30000)
})
