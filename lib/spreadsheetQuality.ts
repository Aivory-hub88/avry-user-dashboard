/**
 * Data-quality profile of a spreadsheet the user attaches to the Deep Diagnostic.
 *
 * Only these metrics leave the server: row values are never stored or sent on. The profile is a finding, like the
 * answer checks and figure origins; it never changes a score or a figure.
 */

export const SPREADSHEET_MAX_BYTES = 5 * 1024 * 1024
export const SPREADSHEET_MAX_ROWS = 50_000
export const SPREADSHEET_ACCEPT = '.csv,.xlsx'

export type ColumnKind = 'empty' | 'number' | 'date' | 'text' | 'mixed'

export interface ColumnProfile {
  /** Header as written (trimmed), or '' when the header cell is blank. */
  name: string
  kind: ColumnKind
  /** Share of data rows with a value, 0..1. */
  filled: number
}

export type QualityFlag =
  | 'blank_headers'
  | 'duplicate_headers'
  | 'duplicate_rows'
  | 'sparse_columns'
  | 'mixed_types'
  | 'stale_dates'
  | 'no_date_column'

export interface SpreadsheetQuality {
  rows: number
  columns: number
  /** Share of all data cells that hold a value, 0..1. */
  completeness: number
  /** Share of data rows that repeat an earlier row exactly, 0..1. */
  duplicateRows: number
  blankHeaders: number
  duplicateHeaders: number
  /** Columns with under half their cells filled. */
  sparseColumns: number
  /** Columns that mix numbers, dates and text. */
  mixedColumns: number
  /** Newest date found in any date column, ISO yyyy-mm-dd, or null when there is no date column. */
  latestDate: string | null
  /** Whole days between latestDate and the day of profiling, or null. */
  latestDateAgeDays: number | null
  columnProfiles: ColumnProfile[]
  flags: QualityFlag[]
  /** True when the sheet had more rows than SPREADSHEET_MAX_ROWS and only the first were profiled. */
  truncated: boolean
}

/** Minimal RFC 4180 reader: quotes, escaped quotes, CRLF, and a comma/semicolon/tab delimiter guess. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, '')
  const firstLine = src.split(/\r?\n/, 1)[0] ?? ''
  const count = (ch: string) => firstLine.split(ch).length - 1
  const delim = [',', ';', '\t'].reduce((best, ch) => (count(ch) > count(best) ? ch : best), ',')

  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') { cell += '"'; i++ } else quoted = false
      } else cell += ch
    } else if (ch === '"') quoted = true
    else if (ch === delim) { row.push(cell); cell = '' }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++
      row.push(cell); cell = ''
      rows.push(row); row = []
      if (rows.length > SPREADSHEET_MAX_ROWS + 1) return rows
    } else cell += ch
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row) }
  return rows
}

const NUMBER_RE = /^[-+]?(\d{1,3}([.,]\d{3})+|\d+)([.,]\d+)?%?$/
const ISO_DATE_RE = /^(\d{4})-(\d{1,2})-(\d{1,2})([T ].*)?$/
const DAY_FIRST_RE = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/

/** A calendar date in a form people actually type, parsed to a UTC day, or null. */
export function parseDateCell(v: string): Date | null {
  let y: number, m: number, d: number
  const iso = ISO_DATE_RE.exec(v)
  if (iso) { y = +iso[1]; m = +iso[2]; d = +iso[3] } else {
    const df = DAY_FIRST_RE.exec(v)
    if (!df) return null
    // Day-first is the norm for the markets Aivory serves; a month above 12 means the cell was month-first.
    let a = +df[1], b = +df[2]
    if (b > 12 && a <= 12) [a, b] = [b, a]
    d = a; m = b; y = +df[3]
  }
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1990 || y > 2100) return null
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? dt : null
}

const isoDay = (d: Date) => d.toISOString().slice(0, 10)

/** Profile a table whose first row is the header. `today` is injectable so results are testable. */
export function profileTable(table: string[][], today: Date = new Date()): SpreadsheetQuality {
  const header = (table[0] ?? []).map(h => (h ?? '').trim())
  const width = Math.max(header.length, ...table.slice(1).map(r => r.length), 0)
  const all = table.slice(1).filter(r => r.some(c => (c ?? '').trim() !== ''))
  const truncated = all.length > SPREADSHEET_MAX_ROWS
  const data = truncated ? all.slice(0, SPREADSHEET_MAX_ROWS) : all

  const names = Array.from({ length: width }, (_, i) => header[i] ?? '')
  const blankHeaders = names.filter(n => n === '').length
  const seen = new Set<string>()
  let duplicateHeaders = 0
  for (const n of names) {
    if (!n) continue
    const k = n.toLowerCase()
    if (seen.has(k)) duplicateHeaders++
    else seen.add(k)
  }

  let filledCells = 0
  let latest: Date | null = null
  const columnProfiles: ColumnProfile[] = []
  let sparseColumns = 0
  let mixedColumns = 0

  for (let c = 0; c < width; c++) {
    let filled = 0, numbers = 0, dates = 0, texts = 0
    for (const r of data) {
      const v = (r[c] ?? '').trim()
      if (!v) continue
      filled++
      const dt = parseDateCell(v)
      if (dt) {
        dates++
        if (!latest || dt > latest) latest = dt
      } else if (NUMBER_RE.test(v)) numbers++
      else texts++
    }
    filledCells += filled
    const kinds = [numbers, dates, texts].filter(n => n > 0).length
    // A column is "mixed" only when the minority type is more than a stray cell (over 5% of filled values).
    const major = Math.max(numbers, dates, texts)
    const mixed = kinds > 1 && filled - major > filled * 0.05
    let kind: ColumnKind = 'empty'
    if (filled > 0) kind = mixed ? 'mixed' : major === dates ? 'date' : major === numbers ? 'number' : 'text'
    const share = data.length ? filled / data.length : 0
    if (data.length && share < 0.5) sparseColumns++
    if (kind === 'mixed') mixedColumns++
    columnProfiles.push({ name: names[c], kind, filled: Number(share.toFixed(3)) })
  }

  const seenRows = new Set<string>()
  let dupes = 0
  for (const r of data) {
    const key = Array.from({ length: width }, (_, i) => (r[i] ?? '').trim().toLowerCase()).join('\u0001')
    if (seenRows.has(key)) dupes++
    else seenRows.add(key)
  }

  const cells = data.length * width
  const latestDateAgeDays = latest
    ? Math.max(0, Math.floor((Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()) - latest.getTime()) / 86_400_000))
    : null

  const q: SpreadsheetQuality = {
    rows: data.length,
    columns: width,
    completeness: cells ? Number((filledCells / cells).toFixed(3)) : 0,
    duplicateRows: data.length ? Number((dupes / data.length).toFixed(3)) : 0,
    blankHeaders,
    duplicateHeaders,
    sparseColumns,
    mixedColumns,
    latestDate: latest ? isoDay(latest) : null,
    latestDateAgeDays,
    columnProfiles,
    flags: [],
    truncated,
  }
  q.flags = qualityFlags(q)
  return q
}

export function qualityFlags(q: SpreadsheetQuality): QualityFlag[] {
  const f: QualityFlag[] = []
  if (q.blankHeaders > 0) f.push('blank_headers')
  if (q.duplicateHeaders > 0) f.push('duplicate_headers')
  if (q.duplicateRows >= 0.02) f.push('duplicate_rows')
  if (q.sparseColumns > 0) f.push('sparse_columns')
  if (q.mixedColumns > 0) f.push('mixed_types')
  if (q.latestDateAgeDays !== null && q.latestDateAgeDays > 90) f.push('stale_dates')
  if (q.rows > 0 && q.latestDate === null) f.push('no_date_column')
  return f
}

const FLAG_TEXT: Record<QualityFlag, { en: string; id: string }> = {
  blank_headers: { en: 'Some columns have no header.', id: 'Ada kolom tanpa judul.' },
  duplicate_headers: { en: 'Some column headers repeat.', id: 'Ada judul kolom yang kembar.' },
  duplicate_rows: { en: 'Rows repeat exactly, so counts and totals may be inflated.', id: 'Ada baris yang persis sama, jadi hitungan dan total bisa membengkak.' },
  sparse_columns: { en: 'Some columns are mostly empty.', id: 'Ada kolom yang sebagian besar kosong.' },
  mixed_types: { en: 'Some columns mix numbers, dates and text.', id: 'Ada kolom yang mencampur angka, tanggal, dan teks.' },
  stale_dates: { en: 'The newest date in the sheet is over 90 days old.', id: 'Tanggal terbaru di sheet sudah lebih dari 90 hari lalu.' },
  no_date_column: { en: 'No date column found, so freshness cannot be judged.', id: 'Tidak ada kolom tanggal, jadi kesegaran data tidak bisa dinilai.' },
}

export function qualityFlagText(flag: QualityFlag, locale: 'en' | 'id'): string {
  return FLAG_TEXT[flag][locale]
}

export type SpreadsheetError = 'TOO_LARGE' | 'UNSUPPORTED' | 'NO_DATA' | 'UNREADABLE' | 'FAILED'

/** Client-side pre-check so an obviously wrong file never travels. */
export function precheckSpreadsheet(file: { name: string; size: number }): SpreadsheetError | null {
  if (file.size > SPREADSHEET_MAX_BYTES) return 'TOO_LARGE'
  const ext = file.name.split('.').pop()?.toLowerCase()
  return ext === 'csv' || ext === 'xlsx' ? null : 'UNSUPPORTED'
}

/** What the user is told when a spreadsheet cannot be used. Never blocks the diagnostic. */
export function spreadsheetErrorMessage(code: SpreadsheetError, locale: 'en' | 'id'): string {
  const id: Record<SpreadsheetError, string> = {
    TOO_LARGE: 'File terlalu besar (maks 5 MB). Anda bisa lanjut tanpa spreadsheet.',
    UNSUPPORTED: 'Format belum didukung. Gunakan CSV atau XLSX, atau lanjut tanpa spreadsheet.',
    NO_DATA: 'Tidak ada baris data di file ini. Anda bisa lanjut tanpa spreadsheet.',
    UNREADABLE: 'File tidak bisa dibaca. Anda bisa lanjut tanpa spreadsheet.',
    FAILED: 'Gagal mengunggah spreadsheet. Anda bisa lanjut tanpa spreadsheet.',
  }
  const en: Record<SpreadsheetError, string> = {
    TOO_LARGE: 'File is too large (max 5 MB). You can continue without a spreadsheet.',
    UNSUPPORTED: 'Unsupported format. Use CSV or XLSX, or continue without a spreadsheet.',
    NO_DATA: 'No data rows in this file. You can continue without a spreadsheet.',
    UNREADABLE: 'The file could not be read. You can continue without a spreadsheet.',
    FAILED: 'Could not upload the spreadsheet. You can continue without a spreadsheet.',
  }
  return (locale === 'id' ? id : en)[code]
}
