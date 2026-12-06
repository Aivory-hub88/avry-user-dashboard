/**
 * GET  /api/diagnostics/consent  → the signed-in user's latest consent record, or null
 * POST /api/diagnostics/consent  → append a consent row for the current wording
 *
 * Append-only evidence for the Deep Diagnostic consent gate
 * (migrations/dashboard-diagnostic-consent.sql). user_id comes only from the
 * verified JWT. The server decides which wording version counts: a client
 * cannot record consent to a version other than the current one.
 */
import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/db'
import { getAuthUser } from '@/lib/serverAuth'
import { CONSENT_VERSION } from '@/lib/diagnosticConsent'

export const runtime = 'nodejs'

function userId(request: NextRequest): string | null {
  try {
    return getAuthUser(request)?.user_id ?? null
  } catch (err) {
    console.error('[api/diagnostics/consent] auth misconfiguration:', err)
    return null
  }
}

export async function GET(request: NextRequest) {
  const uid = userId(request)
  if (!uid) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  try {
    const { rows } = await query(
      `SELECT version, granted, scopes, created_at
         FROM dashboard.diagnostic_consents
        WHERE user_id = $1
        ORDER BY created_at DESC, id DESC
        LIMIT 1`,
      [uid]
    )
    return NextResponse.json({ current_version: CONSENT_VERSION, consent: rows[0] ?? null })
  } catch (err) {
    console.error('[api/diagnostics/consent] GET failed:', err)
    return NextResponse.json({ error: 'Consent storage unavailable' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const uid = userId(request)
  if (!uid) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })

  let body: Record<string, unknown>
  try {
    body = (await request.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  if (body?.version !== CONSENT_VERSION) {
    return NextResponse.json(
      { error: 'Consent wording is out of date. Reload the page.', current_version: CONSENT_VERSION },
      { status: 409 }
    )
  }
  const locale = body.locale === 'id' ? 'id' : 'en'
  const scopes = { website: true, document: true } // what the wording above covers

  try {
    await query(
      `INSERT INTO dashboard.diagnostic_consents (user_id, version, granted, scopes, locale)
       VALUES ($1, $2, true, $3, $4)`,
      [uid, CONSENT_VERSION, JSON.stringify(scopes), locale]
    )
  } catch (err) {
    console.error('[api/diagnostics/consent] POST failed:', err)
    return NextResponse.json({ error: 'Consent storage unavailable' }, { status: 500 })
  }
  return NextResponse.json({ ok: true, version: CONSENT_VERSION })
}
