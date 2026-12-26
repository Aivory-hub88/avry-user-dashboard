import { describe, expect, it, vi } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'
import JSZip from 'jszip'
import { jsPDF } from 'jspdf'

const gate = vi.hoisted(() => ({ ok: true }))
vi.mock('@/lib/planGate', () => ({
  requirePaidPlan: async () => (gate.ok ? { ok: true } : { ok: false, response: NextResponse.json({}, { status: 402 }) }),
}))

import { POST } from './route'

async function send(name: string, content: BlobPart) {
  const form = new FormData()
  form.append('file', new File([content], name))
  const res = await POST(new NextRequest('http://localhost/x', { method: 'POST', body: form }))
  return { status: res.status, body: await res.json() }
}

async function zip(files: Record<string, string>) {
  const z = new JSZip()
  for (const [k, v] of Object.entries(files)) z.file(k, v)
  return z.generateAsync({ type: 'arraybuffer' })
}

describe('POST /api/workflows/copilot/attachment', () => {
  it('refuses callers without the plan', async () => {
    gate.ok = false
    expect((await send('a.txt', 'halo')).status).toBe(402)
    gate.ok = true
  })

  it('reads a PDF', async () => {
    const pdf = new jsPDF()
    pdf.text('Kirim laporan stok setiap Senin', 10, 10)
    const { status, body } = await send('SOP.pdf', pdf.output('arraybuffer'))
    expect(status).toBe(200)
    expect(body.text).toContain('Kirim laporan stok setiap Senin')
  })

  it('reads a Word file', async () => {
    const file = await zip({
      '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
      '_rels/.rels': '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
      'word/document.xml': '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Setujui dulu ke manajer</w:t></w:r></w:p></w:body></w:document>',
    })
    expect((await send('sop.docx', file)).body.text).toBe('Setujui dulu ke manajer')
  })

  it('reads an Excel file and keeps its rows and columns', async () => {
    const file = await zip({
      'xl/workbook.xml': '<workbook><sheets><sheet name="Stok" sheetId="1"/></sheets></workbook>',
      'xl/worksheets/sheet1.xml':
        '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>SKU</t></is></c><c r="B1" t="inlineStr"><is><t>Sisa</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>KP-1</t></is></c><c r="B2"><v>4</v></c></row></sheetData></worksheet>',
    })
    expect((await send('stok.xlsx', file)).body.text).toBe('Sheet: Stok\nSKU\tSisa\nKP-1\t4')
  })

  it('says why a file cannot be used', async () => {
    expect((await send('foto.png', 'x')).body.code).toBe('UNSUPPORTED')
    expect((await send('kosong.txt', '  \n ')).body.code).toBe('NO_TEXT')
    expect((await send('rusak.pdf', 'not a pdf')).body.code).toBe('UNREADABLE')
    expect((await send('besar.txt', 'x'.repeat(5 * 1024 * 1024 + 1))).body.code).toBe('TOO_LARGE')
  })
})
