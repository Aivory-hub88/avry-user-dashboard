import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import { parseCsv, parseDateCell, profileTable, qualityFlagText } from './spreadsheetQuality'
import { readXlsx, serialToIso } from './xlsxRead'

const TODAY = new Date(Date.UTC(2026, 11, 6))

describe('parseCsv', () => {
  it('handles quotes, escaped quotes, CRLF and a BOM', () => {
    const t = parseCsv('﻿name,note\r\n"Doe, J","said ""hi"""\r\nA,B\r\n')
    expect(t).toEqual([['name', 'note'], ['Doe, J', 'said "hi"'], ['A', 'B']])
  })
  it('guesses a semicolon delimiter', () => {
    expect(parseCsv('a;b\n1;2')).toEqual([['a', 'b'], ['1', '2']])
  })
})

describe('parseDateCell', () => {
  it('reads ISO and day-first dates, rejects nonsense', () => {
    expect(parseDateCell('2026-03-05')?.toISOString().slice(0, 10)).toBe('2026-03-05')
    expect(parseDateCell('05/03/2026')?.toISOString().slice(0, 10)).toBe('2026-03-05')
    expect(parseDateCell('03/25/2026')?.toISOString().slice(0, 10)).toBe('2026-03-25')
    expect(parseDateCell('31/02/2026')).toBeNull()
    expect(parseDateCell('hello')).toBeNull()
    expect(parseDateCell('12')).toBeNull()
  })
})

describe('profileTable', () => {
  it('scores a clean sheet with no flags', () => {
    const q = profileTable([
      ['date', 'customer', 'amount'],
      ['2026-12-01', 'A', '100'],
      ['2026-12-02', 'B', '250'],
      ['2026-12-03', 'C', '75'],
    ], TODAY)
    expect(q.rows).toBe(3)
    expect(q.completeness).toBe(1)
    expect(q.latestDate).toBe('2026-12-03')
    expect(q.latestDateAgeDays).toBe(3)
    expect(q.flags).toEqual([])
    expect(q.columnProfiles.map(c => c.kind)).toEqual(['date', 'text', 'number'])
  })

  it('flags blank and duplicate headers, duplicate rows, sparse and stale data', () => {
    const q = profileTable([
      ['date', '', 'Date', 'notes'],
      ['2026-01-01', 'x', '1', ''],
      ['2026-01-01', 'x', '1', ''],
      ['2026-01-02', 'y', '2', ''],
      ['2026-01-03', 'z', '3', 'n'],
    ], TODAY)
    expect(q.blankHeaders).toBe(1)
    expect(q.duplicateHeaders).toBe(1)
    expect(q.duplicateRows).toBe(0.25)
    expect(q.sparseColumns).toBe(1)
    expect(q.flags).toEqual(expect.arrayContaining(['blank_headers', 'duplicate_headers', 'duplicate_rows', 'sparse_columns', 'stale_dates']))
  })

  it('flags a column that mixes numbers and text, but ignores one stray cell in a long column', () => {
    const mixed = profileTable([['v'], ['1'], ['2'], ['abc'], ['def']], TODAY)
    expect(mixed.mixedColumns).toBe(1)
    const rows = [['v'], ...Array.from({ length: 40 }, (_, i) => [String(i + 1)]), ['n/a']]
    expect(profileTable(rows, TODAY).mixedColumns).toBe(0)
  })

  it('reports no date column and handles an empty sheet', () => {
    expect(profileTable([['a'], ['x']], TODAY).flags).toContain('no_date_column')
    const e = profileTable([], TODAY)
    expect(e.rows).toBe(0)
    expect(e.flags).toEqual([])
  })

  it('skips fully blank rows', () => {
    expect(profileTable([['a', 'b'], ['', ''], ['1', '2']], TODAY).rows).toBe(1)
  })

  it('has text for every flag in both languages', () => {
    for (const f of ['blank_headers', 'duplicate_headers', 'duplicate_rows', 'sparse_columns', 'mixed_types', 'stale_dates', 'no_date_column'] as const) {
      expect(qualityFlagText(f, 'en')).toBeTruthy()
      expect(qualityFlagText(f, 'id')).toBeTruthy()
    }
  })
})

describe('readXlsx', () => {
  async function build(): Promise<Uint8Array> {
    const z = new JSZip()
    z.file('xl/sharedStrings.xml', '<sst><si><t>date</t></si><si><t>name</t></si><si><t>A &amp; B</t></si></sst>')
    z.file('xl/styles.xml', '<styleSheet><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>')
    z.file('xl/worksheets/sheet1.xml',
      '<worksheet><sheetData>' +
      '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="inlineStr"><is><t>qty</t></is></c></row>' +
      '<row r="2"><c r="A2" s="1"><v>46357</v></c><c r="B2" t="s"><v>2</v></c><c r="D2"><v>7</v></c></row>' +
      '</sheetData></worksheet>')
    return z.generateAsync({ type: 'uint8array' })
  }

  it('reads strings, inline strings, gaps and date serials', async () => {
    const t = await readXlsx(await build())
    expect(t[0]).toEqual(['date', 'name', 'qty'])
    expect(t[1]).toEqual([serialToIso(46357), 'A & B', '', '7'])
    expect(serialToIso(25569)).toBe('1970-01-01')
  })

  it('converts date serials when the writer marks numbers with t="n" (openpyxl)', async () => {
    const z = new JSZip()
    z.file('xl/styles.xml', '<styleSheet><numFmts count="1"><numFmt numFmtId="165" formatCode="yyyy-mm-dd"/></numFmts><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="165"/></cellXfs></styleSheet>')
    z.file('xl/worksheets/sheet1.xml', '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>d</t></is></c></row><row r="2"><c r="A2" s="1" t="n"><v>46357</v></c><c r="B2" s="0" t="n"><v>46357</v></c></row></sheetData></worksheet>')
    const t = await readXlsx(await z.generateAsync({ type: 'uint8array' }))
    expect(t[1]).toEqual([serialToIso(46357), '46357'])
  })

  it('rejects a zip with no worksheet', async () => {
    const z = new JSZip(); z.file('hello.txt', 'x')
    await expect(readXlsx(await z.generateAsync({ type: 'uint8array' }))).rejects.toThrow()
  })
})
