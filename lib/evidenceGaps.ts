/**
 * What evidence is still missing behind the report's numbers.
 *
 * For each figure that rests only on the user's say-so or on an assumption Aivory filled in, this names a concrete
 * thing the user could provide to firm it up. Derived from the figure origins, the answer checks and what was
 * attached (website, document, spreadsheet), so it cannot disagree with them.
 *
 * Findings only: never changes a score or a figure. Nothing here asks for access to a system; every item is a file
 * or a number the user already has.
 */
import type { Contradiction } from '@/lib/diagnosticContradictions'
import type { FigureOriginItem } from '@/lib/figureOrigins'
import type { SpreadsheetQuality } from '@/lib/spreadsheetQuality'
import { structuredSops, type SopProfile } from '@/lib/sopEvidence'

export type GapPriority = 'high' | 'normal'

export interface EvidenceGap {
  id: string
  priority: GapPriority
  /** The claim that is not backed yet. */
  en: string
  id_: string
  /** What to provide to back it. */
  askEn: string
  askId: string
  /**
   * The Deep Diagnostic step where the user can supply it (a question id or a `_` step key), so the report can link
   * straight to it. Absent when the fix is a judgement, not an input.
   */
  step?: string
}

export interface EvidenceInputs {
  answers: Record<string, unknown>
  origins: FigureOriginItem[]
  contradictions: Contradiction[]
  hasWebsite: boolean
  hasDocument: boolean
  spreadsheet?: SpreadsheetQuality | null
  sopProfiles?: SopProfile[] | null
}

const originOf = (origins: FigureOriginItem[], id: string) => origins.find(o => o.id === id)?.origin

export function buildEvidenceGaps(i: EvidenceInputs): EvidenceGap[] {
  const out: EvidenceGap[] = []
  const hasData = !!i.spreadsheet

  // Assumed inputs the savings figure depends on come first.
  if (originOf(i.origins, 'hourly_rate') === 'model') {
    out.push({
      id: 'hourly_rate', priority: 'high',
      en: 'The cost of an hour of work is a market benchmark, not your figure.',
      id_: 'Biaya satu jam kerja adalah patokan pasar, bukan angka Anda.',
      askEn: 'The real hourly or monthly cost of the people who do this work (from payroll).',
      askId: 'Biaya per jam atau per bulan sebenarnya dari orang yang mengerjakan ini (dari payroll).',
      step: 'hourly_cost',
    })
  }
  if (originOf(i.origins, 'team_size') === 'model') {
    out.push({
      id: 'team_size', priority: 'high',
      en: 'Team size was assumed to be one person.',
      id_: 'Ukuran tim diasumsikan satu orang.',
      askEn: 'How many people spend time on this work.',
      askId: 'Berapa orang yang menghabiskan waktu untuk pekerjaan ini.',
      step: 'fte_count',
    })
  }
  // A spreadsheet of orders or customers does not show how long the work takes, so only a time log would back this.
  if (originOf(i.origins, 'manual_hours') === 'self') {
    out.push({
      id: 'manual_hours', priority: 'high',
      en: 'Manual hours per week are your estimate. Nothing checks them against real activity.',
      id_: 'Jam kerja manual per minggu adalah perkiraan Anda. Belum ada yang mencocokkannya dengan aktivitas nyata.',
      askEn: 'A time log, or an export of the tasks done in one typical week.',
      askId: 'Catatan waktu, atau ekspor tugas yang dikerjakan dalam satu minggu yang biasa.',
      step: 'manual_hours_per_person',
    })
  }
  if (originOf(i.origins, 'investment') === 'model') {
    out.push({
      id: 'investment', priority: 'normal',
      en: 'The investment is an estimate of the recommended scope, not a quote.',
      id_: 'Investasi adalah estimasi lingkup yang direkomendasikan, bukan penawaran harga.',
      askEn: 'A budget you have agreed internally, or a vendor quote.',
      askId: 'Anggaran yang sudah disepakati internal, atau penawaran dari vendor.',
      step: 'budget_range',
    })
  }

  const doc = String(i.answers.process_documentation ?? '')
  const sops = i.sopProfiles ?? []
  // The attached company document is a profile or deck, not a procedure. Only procedure documents that list steps
  // back this claim.
  if ((doc === '75-100%' || doc === '50-75%') && structuredSops(sops).length === 0) {
    out.push(sops.length > 0
      ? {
          id: 'sop', priority: 'normal', step: '_sops',
          en: `You say ${doc} of key processes are documented. ${sops.length === 1 ? 'The procedure document you attached does' : `The ${sops.length} procedure documents you attached do`} not list steps one by one, so ${sops.length === 1 ? 'it does' : 'they do'} not back that.`,
          id_: `Anda menyebut ${doc} proses utama terdokumentasi. ${sops.length === 1 ? 'Dokumen prosedur yang Anda lampirkan' : `${sops.length} dokumen prosedur yang Anda lampirkan`} tidak memuat langkah demi langkah, jadi belum mendukung klaim itu.`,
          askEn: 'A document that lists the steps of your most important process one by one.',
          askId: 'Dokumen yang memuat langkah proses terpenting Anda satu per satu.',
        }
      : {
          id: 'sop', priority: 'normal', step: '_sops',
          en: `You say ${doc} of key processes are documented, but no procedure document was checked.`,
          id_: `Anda menyebut ${doc} proses utama terdokumentasi, tetapi belum ada dokumen prosedur yang diperiksa.`,
          askEn: 'The written procedures (SOPs) of your most important processes. You can attach several.',
          askId: 'Prosedur tertulis (SOP) dari proses-proses terpenting Anda. Boleh beberapa dokumen.',
        })
  }

  if (!hasData) {
    out.push({
      id: 'data', priority: 'normal',
      en: 'Your data readiness score rests on your answers. No data was measured.',
      id_: 'Skor kesiapan data bersandar pada jawaban Anda. Belum ada data yang diukur.',
      askEn: 'A CSV or XLSX you actually work from (customers, orders or stock). Only its quality is measured.',
      askId: 'CSV atau XLSX yang benar-benar Anda pakai (pelanggan, pesanan, atau stok). Hanya kualitasnya yang diukur.',
      step: '_spreadsheet',
    })
  } else if (i.spreadsheet!.flags.includes('stale_dates')) {
    out.push({
      id: 'fresh_data', priority: 'normal',
      en: `The newest date in your spreadsheet is ${i.spreadsheet!.latestDateAgeDays} days old.`,
      id_: `Tanggal terbaru di spreadsheet Anda sudah ${i.spreadsheet!.latestDateAgeDays} hari lalu.`,
      askEn: 'A recent export, so the data reflects how the business runs today.',
      askId: 'Ekspor terbaru, agar data mencerminkan cara bisnis berjalan sekarang.',
      step: '_spreadsheet',
    })
  }

  const conflicts = i.contradictions.filter(c => c.kind === 'conflict').length
  if (conflicts > 0) {
    out.push({
      id: 'conflicts', priority: 'high',
      en: conflicts === 1
        ? 'Two of your answers conflict with each other, so the figures built on them are uncertain.'
        : `${conflicts} pairs of your answers conflict with each other, so the figures built on them are uncertain.`,
      id_: conflicts === 1
        ? 'Dua jawaban Anda saling bertentangan, jadi angka yang dibangun darinya belum pasti.'
        : `${conflicts} pasang jawaban Anda saling bertentangan, jadi angka yang dibangun darinya belum pasti.`,
      askEn: 'Review those answers and correct the one that is wrong.',
      askId: 'Tinjau jawaban itu dan perbaiki yang keliru.',
    })
  }

  if (!i.hasWebsite && !i.hasDocument) {
    out.push({
      id: 'profile', priority: 'normal',
      en: 'The company profile in this report has nothing to read beyond your answers.',
      id_: 'Profil perusahaan di laporan ini tidak punya bahan selain jawaban Anda.',
      askEn: 'Your website address, or a company profile or deck.',
      askId: 'Alamat website Anda, atau company profile atau deck.',
      step: '_website',
    })
  }

  return out.sort((a, b) => (a.priority === b.priority ? 0 : a.priority === 'high' ? -1 : 1))
}
