/**
 * POST /api/diagnostics/consent/withdraw   body: { deleteData?: boolean, locale?: 'en' | 'id' }
 *
 * Withdraws the signed-in user's consent for the Deep Diagnostic by appending a `granted = false` row (the table is
 * append-only; the latest row decides, so the consent gate asks again). With `deleteData`, the user's saved report,
 * blueprint, roadmap and assessment history are deleted in the same request.
 *
 * user_id comes only from the verified JWT. The consent row is written first, so a failure while deleting never
 * leaves consent standing; the reply then says the data is still there.
 *
 * The bridge keeps a finished job for one hour (BullMQ removeOnComplete age 3600), so it holds no durable copy.
 */
import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/db'
import { getAuthUser } from '@/lib/serverAuth'
import { CONSENT_VERSION } from '@/lib/diagnosticConsent'

export const runtime = 'nodejs'

/** Every table that holds a user's Deep Diagnostic data (migrations/dashboard-storage.sql). One statement, so all or none. */
const DELETE_ALL = `
  WITH a AS (DELETE FROM dashboard.diagnostic_contexts WHERE user_id = $1 RETURNING 1),
       b AS (DELETE FROM dashboard.diagnostic_results  WHERE user_id = $1 RETURNING 1),
       c AS (DELETE FROM dashboard.blueprints          WHERE user_id = $1 RETURNING 1),
       d AS (DELETE FROM dashboard.roadmaps            WHERE user_id = $1 RETURNING 1),
       e AS (DELETE FROM dashboard.diagnostic_history  WHERE user_id = $1 RETURNING 1)
  SELECT (SELECT count(*) FROM a)::int + (SELECT count(*) FROM b)::int + (SELECT count(*) FROM c)::int
       + (SELECT count(*) FROM d)::int + (SELECT count(*) FROM e)::int AS removed`

export async function POST(request: NextRequest) {
  let uid: string | null = null
  try {
    uid = getAuthUser(request)?.user_id ?? null
  } catch (err) {
    console.error('[api/diagnostics/consent/withdraw] auth misconfiguration:', err)
  }
  if (!uid) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })

  let body: Record<string, unknown> = {}
  try {
    body = ((await request.json()) as Record<string, unknown>) ?? {}
  } catch {
    // An empty body is a plain withdrawal.
  }
  const deleteData = body.deleteData === true
  const locale = body.locale === 'id' ? 'id' : 'en'

  try {
    await query(
      `INSERT INTO dashboard.diagnostic_consents (user_id, version, granted, scopes, locale)
       VALUES ($1, $2, false, $3, $4)`,
      [uid, CONSENT_VERSION, JSON.stringify({ dataDeleted: deleteData }), locale]
    )
  } catch (err) {
    console.error('[api/diagnostics/consent/withdraw] withdraw failed:', err)
    return NextResponse.json({ error: 'Consent storage unavailable' }, { status: 500 })
  }

  if (!deleteData) return NextResponse.json({ ok: true, withdrawn: true, deleted: false })

  try {
    const { rows } = await query(DELETE_ALL, [uid])
    return NextResponse.json({ ok: true, withdrawn: true, deleted: true, removed: Number(rows[0]?.removed ?? 0) })
  } catch (err) {
    console.error('[api/diagnostics/consent/withdraw] delete failed:', err)
    return NextResponse.json({ ok: false, withdrawn: true, deleted: false, error: 'Consent withdrawn, but the saved data could not be deleted. Try again.' }, { status: 500 })
  }
}
