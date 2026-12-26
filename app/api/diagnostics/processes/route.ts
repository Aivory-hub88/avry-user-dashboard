/**
 * POST /api/diagnostics/processes: which processes from the library the client describes (ADR-027 stage 2).
 *
 * Only the three free-text answers leave the dashboard, and only for a user who agreed to the wording that names this
 * use. It does not use up a run, so the bridge limits how often one user may call it.
 */
import { NextRequest, NextResponse } from 'next/server'
import { VPS_BRIDGE_CONFIG } from '@/lib/config'
import { bridgeCallerHeadersFor } from '@/lib/bridgeCaller'
import { query } from '@/lib/db'
import { CONSENT_VERSION } from '@/lib/diagnosticConsent'
import { requireRunLeft } from '@/lib/featureUses'
import { processEngineMode } from '@/lib/processEngineMode'
import { getAuthUser } from '@/lib/serverAuth'

export const runtime = 'nodejs'
export const maxDuration = 30

const MAX_CHARS = 4000
const clip = (v: unknown): string =>
  (Array.isArray(v) ? v.filter((x) => typeof x === 'string').join('\n') : typeof v === 'string' ? v : '').slice(0, MAX_CHARS)

async function agreedToCurrentWording(userId: string): Promise<boolean> {
  const { rows } = await query(
    `SELECT version, granted
       FROM dashboard.diagnostic_consents
      WHERE user_id = $1
      ORDER BY created_at DESC, id DESC
      LIMIT 1`,
    [userId]
  )
  return rows[0]?.granted === true && rows[0].version === CONSENT_VERSION
}

export async function POST(request: NextRequest) {
  if (processEngineMode() === 'off') return NextResponse.json({ message: 'Not found' }, { status: 404 })

  let body: Record<string, unknown> | null
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ message: 'Invalid JSON body' }, { status: 400 })
  }

  const gate = await requireRunLeft(request, 'snapshot')
  if (!gate.ok) return gate.response

  try {
    const userId = getAuthUser(request)?.user_id
    if (!userId || !(await agreedToCurrentWording(userId))) {
      return NextResponse.json({ message: 'Consent required', code: 'CONSENT_REQUIRED' }, { status: 403 })
    }
    const res = await fetch(`${VPS_BRIDGE_CONFIG.baseUrl}/diagnostics/processes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...bridgeCallerHeadersFor(request) },
      body: JSON.stringify({
        pain_points: clip(body?.pain_points),
        manual_processes: clip(body?.manual_processes),
        pain_point_hours: clip(body?.pain_point_hours),
      }),
      signal: AbortSignal.timeout(20_000),
    })
    const data = res.ok ? await res.json().catch(() => null) : null
    if (!Array.isArray(data?.matches)) {
      return NextResponse.json({ message: 'Process matching is unavailable' }, { status: res.status === 429 ? 429 : 502 })
    }
    return NextResponse.json({ matches: data.matches })
  } catch (err) {
    console.error('[api/diagnostics/processes] failed:', err instanceof Error ? err.message : 'unknown error')
    return NextResponse.json({ message: 'Process matching is unavailable' }, { status: 502 })
  }
}
