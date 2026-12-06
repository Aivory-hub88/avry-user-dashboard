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

export type ClaimResult =
  | { ok: true; address: string | null; imapPassword: string | null }
  | { ok: false; message: string }

/**
 * Claims `localPart` with the password the customer chose. The password goes
 * only in the POST body: never in the URL, storage or a log line, and it is not
 * kept here. `imapPassword` is a one-time secret the server may return for mail
 * apps; the caller shows it once and drops it.
 */
export async function claimAddress(localPart: string, password: string): Promise<ClaimResult> {
  const res = await authedFetch(`${BASE}/claim`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ local_part: localPart, password }),
  })
  if (!res.ok) return { ok: false, message: refusalMessage(await refusal(res)) }
  const body = await res.json().catch(() => null)
  return {
    ok: true,
    address: typeof body?.address === 'string' ? body.address : null,
    imapPassword: typeof body?.imap_password === 'string' && body.imap_password ? body.imap_password : null,
  }
}
