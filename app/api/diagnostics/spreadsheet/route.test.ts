import { describe, expect, it, vi } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const gate = vi.hoisted(() => ({ ok: true as boolean }))
vi.mock('@/lib/featureUses', () => ({
  requireRunLeft: async () => (gate.ok ? { ok: true } : { ok: false, response: NextResponse.json({ message: 'no' }, { status: 401 }) }),
}))

import { POST } from './route'

function req(file?: File) {
  const form = new FormData()
  if (file) form.append('file', file)
  return new NextRequest('http://localhost/api/diagnostics/spreadsheet', { method: 'POST', body: form })
}

describe('POST /api/diagnostics/spreadsheet', () => {
  it('refuses callers who fail the run gate', async () => {
    gate.ok = false
    expect((await POST(req(new File(['a\n1'], 'x.csv')))).status).toBe(401)
    gate.ok = true
  })

  it('returns metrics, never rows, for a CSV', async () => {
    const res = await POST(req(new File(['date,name\n2026-12-01,Secret Name\n2026-12-01,Secret Name\n'], 'x.csv')))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.quality.rows).toBe(2)
    expect(body.quality.duplicateRows).toBe(0.5)
    expect(JSON.stringify(body)).not.toContain('Secret Name')
  })

  it('rejects unsupported types, empty sheets and missing files', async () => {
    expect((await POST(req(new File(['x'], 'x.pdf')))).status).toBe(415)
    const empty = await POST(req(new File(['a,b\n'], 'x.csv')))
    expect(empty.status).toBe(422)
    expect((await empty.json()).code).toBe('NO_DATA')
    expect((await POST(req())).status).toBe(400)
  })

  it('rejects a corrupt xlsx as unreadable', async () => {
    const res = await POST(req(new File(['not a zip'], 'x.xlsx')))
    expect(res.status).toBe(422)
    expect((await res.json()).code).toBe('UNREADABLE')
  })
})
