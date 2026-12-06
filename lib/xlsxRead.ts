import JSZip from 'jszip'
import { SPREADSHEET_MAX_ROWS } from '@/lib/spreadsheetQuality'

/**
 * Reads the first worksheet of an .xlsx into a plain string table. Server-side only; values are used to compute
 * quality metrics and are never kept. Formulas are read as their cached value. Dates become ISO yyyy-mm-dd.
 */

const unescapeXml = (s: string) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, '&')

const textOf = (xml: string) =>
  unescapeXml([...xml.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(m => m[1]).join(''))

function colIndex(ref: string): number {
  let n = 0
  for (const ch of ref.replace(/[^A-Z]/gi, '').toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n - 1
}

const BUILTIN_DATE_FMTS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47])

/** Style indexes (cellXfs positions) whose number format is a date. */
function dateStyles(stylesXml: string): Set<number> {
  const customDate = new Set<number>()
  for (const m of stylesXml.matchAll(/<numFmt\s+[^>]*numFmtId="(\d+)"[^>]*formatCode="([^"]*)"/g)) {
    // Strip quoted literals and [colors]; what is left has y/d/m/h/s letters only for date or time formats.
    const code = unescapeXml(m[2]).replace(/"[^"]*"|\[[^\]]*\]|\\./g, '')
    if (/[ymd]/i.test(code)) customDate.add(+m[1])
  }
  const out = new Set<number>()
  const xfs = /<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(stylesXml)?.[1] ?? ''
  let i = 0
  for (const m of xfs.matchAll(/<xf\s[^>]*?numFmtId="(\d+)"/g)) {
    const id = +m[1]
    if (BUILTIN_DATE_FMTS.has(id) || customDate.has(id)) out.add(i)
    i++
  }
  return out
}

/** Excel serial day (1900 system) to ISO date. Serial 25569 is 1970-01-01. */
export function serialToIso(serial: number): string {
  return new Date(Math.round((serial - 25569) * 86_400_000)).toISOString().slice(0, 10)
}

export async function readXlsx(bytes: Uint8Array): Promise<string[][]> {
  const zip = await JSZip.loadAsync(bytes)

  const sheetPath = Object.keys(zip.files)
    .filter(p => /^xl\/worksheets\/sheet\d+\.xml$/.test(p))
    .sort((a, b) => parseInt(a.replace(/\D/g, ''), 10) - parseInt(b.replace(/\D/g, ''), 10))[0]
  if (!sheetPath) throw new Error('no worksheet')

  const shared: string[] = []
  const sst = await zip.file('xl/sharedStrings.xml')?.async('string')
  if (sst) for (const m of sst.matchAll(/<si>([\s\S]*?)<\/si>/g)) shared.push(textOf(m[1]))

  const stylesXml = await zip.file('xl/styles.xml')?.async('string')
  const dates = stylesXml ? dateStyles(stylesXml) : new Set<number>()

  const sheet = await zip.file(sheetPath)!.async('string')
  const table: string[][] = []
  for (const rm of sheet.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const row: string[] = []
    for (const cm of rm[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1]
      const ref = /\br="([A-Z]+)\d+"/.exec(attrs)?.[1]
      const type = /\bt="(\w+)"/.exec(attrs)?.[1]
      const style = /\bs="(\d+)"/.exec(attrs)?.[1]
      const inner = cm[2] ?? ''
      const v = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1]
      let val = ''
      if (type === 's' && v !== undefined) val = shared[+v] ?? ''
      else if (type === 'inlineStr') val = textOf(inner)
      else if (v !== undefined) {
        val = unescapeXml(v)
        // Writers differ: Excel omits t for numbers, openpyxl writes t="n". Both are numbers.
        if ((!type || type === 'n') && style !== undefined && dates.has(+style) && isFinite(+val)) val = serialToIso(+val)
      }
      const idx = ref ? colIndex(ref) : row.length
      while (row.length < idx) row.push('')
      row[idx] = val
    }
    table.push(row)
    if (table.length > SPREADSHEET_MAX_ROWS + 1) break
  }
  return table
}
