import { NextRequest, NextResponse } from 'next/server'
import { requireRunLeft } from '@/lib/featureUses'
import { SPREADSHEET_MAX_BYTES, parseCsv, profileTable } from '@/lib/spreadsheetQuality'
import { readXlsx } from '@/lib/xlsxRead'

// Optional spreadsheet for the Deep Diagnostic. Only data-quality metrics come back; the rows are never stored.
export const runtime = 'nodejs'
export const maxDuration = 30

export async function POST(request: NextRequest) {
  const gate = await requireRunLeft(request, 'snapshot')
  if (!gate.ok) return gate.response

  let form: FormData
  try {
    form = await request.formData()
  } catch {
    return NextResponse.json({ message: 'Invalid upload' }, { status: 400 })
  }
  const file = form.get('file')
  if (!(file instanceof File)) return NextResponse.json({ message: 'No file' }, { status: 400 })
  if (file.size > SPREADSHEET_MAX_BYTES) return NextResponse.json({ message: 'File too large', code: 'TOO_LARGE' }, { status: 413 })

  const ext = file.name.split('.').pop()?.toLowerCase()
  if (ext !== 'csv' && ext !== 'xlsx') return NextResponse.json({ message: 'Unsupported file type', code: 'UNSUPPORTED' }, { status: 415 })

  try {
    const bytes = new Uint8Array(await file.arrayBuffer())
    const table = ext === 'csv' ? parseCsv(new TextDecoder('utf-8').decode(bytes)) : await readXlsx(bytes)
    const quality = profileTable(table)
    if (quality.rows === 0 || quality.columns === 0) return NextResponse.json({ message: 'No data rows', code: 'NO_DATA' }, { status: 422 })
    return NextResponse.json({ quality })
  } catch {
    return NextResponse.json({ message: 'Could not read the file', code: 'UNREADABLE' }, { status: 422 })
  }
}
