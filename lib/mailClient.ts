'use client'

/**
 * Browser calls for the Aivory Mail page. Endpoint names are the backend
 * session's proposal; adjust here only if that PR differs.
 *   GET  /api/v1/mail/status
 *   GET  /api/v1/mail/availability?local_part=
 *   POST /api/v1/mail/claim  { local_part }
 */
import { authedFetch } from '@/lib/deployAuth'
import { SERVICES } from '@/config/services'
import {
  parseMailStatus,
  refusalMessage,
  type MailRefusal,
  type MailStatus,
} from '@/lib/aivoryMail'

const BASE = `${SERVICES.BACKEND}/api/v1/mail`

async function refusal(res: Response): Promise<MailRefusal> {
  const body = await res.json().catch(() => null)
  const detail = body?.detail ?? body
  return {
    status: res.status,
    code: typeof detail?.code === 'string' ? detail.code : typeof body?.code === 'string' ? body.code : undefined,
    message:
      typeof detail === 'string' ? detail : typeof detail?.error === 'string' ? detail.error : typeof detail?.message === 'string' ? detail.message : undefined,
  }
}

export async function fetchMailStatus(): Promise<MailStatus> {
  const res = await authedFetch(`${BASE}/status`)
  // A missing record means nothing has been bought yet, not an error.
  if (res.status === 404) return { active: false, expires_at: null, quota: { used: 0, total: 0 }, addresses: [], assistant_active: false }
  if (!res.ok) throw new Error(refusalMessage(await refusal(res)))
  const status = parseMailStatus(await res.json().catch(() => null))
  if (!status) throw new Error('Mail returned something unexpected. Try again in a moment.')
  return status
}

export type Availability = { available: true } | { available: false; message: string }

/**
 * Asks whether a name is free. When the backend has no such check (404/405),
 * says it is available and lets the claim itself report a clash.
 */
export async function checkAvailability(localPart: string): Promise<Availability> {
  const res = await authedFetch(`${BASE}/availability?local_part=${encodeURIComponent(localPart)}`)
  if (res.status === 404 || res.status === 405) return { available: true }
  if (!res.ok) return { available: false, message: refusalMessage(await refusal(res)) }
  const body = await res.json().catch(() => null)
  if (body?.available === true) return { available: true }
  return { available: false, message: refusalMessage({ status: 409, code: typeof body?.reason === 'string' ? body.reason : 'taken' }) }
}

export async function claimAddress(localPart: string): Promise<{ ok: true } | { ok: false; message: string }> {
  const res = await authedFetch(`${BASE}/claim`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ local_part: localPart }),
  })
  if (res.ok) return { ok: true }
  return { ok: false, message: refusalMessage(await refusal(res)) }
}
