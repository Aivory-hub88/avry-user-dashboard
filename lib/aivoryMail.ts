/**
 * Aivory Mail page logic that does not touch the network or React: prices and
 * labels (built from lib/tiers.ts, the single source of figures), address-name
 * validation, and turning backend answers into messages a person can act on.
 *
 * The backend is authoritative on every rule here. The client checks exist
 * only to save a round trip and to explain a refusal in plain words.
 */
import {
  MAIL_ANNUAL_PRICE_USD,
  MAIL_ASSISTANT_MONTHLY_PRICE_USD,
  MAIL_EXTRA_PACKS,
  MAIL_INCLUDED_MAILBOXES,
} from '@/lib/tiers'

export const MAIL_DEFAULT_DOMAIN = 'aivorymail.com'
export const MAIL_PLAN_PRODUCT = 'mail_annual'
export const MAIL_ASSISTANT_PRODUCT = 'mail_assistant'

const MAIL_PRODUCT_IDS: ReadonlySet<string> = new Set([
  MAIL_PLAN_PRODUCT,
  MAIL_ASSISTANT_PRODUCT,
  ...MAIL_EXTRA_PACKS.map((p) => p.productId),
])

/** True for a product id the Mail page may send to checkout. */
export function isMailProduct(product: string): boolean {
  return MAIL_PRODUCT_IDS.has(product)
}

/** "$15", "$0.50", "$2": whole dollars stay bare, cents get two digits. */
export function formatUsd(amount: number): string {
  return Number.isInteger(amount) ? `$${amount}` : `$${amount.toFixed(2)}`
}

export function mailPlanPriceLabel(): string {
  return `${formatUsd(MAIL_ANNUAL_PRICE_USD)}/year`
}

export function mailAssistantPriceLabel(): string {
  return `${formatUsd(MAIL_ASSISTANT_MONTHLY_PRICE_USD)}/month`
}

export interface MailExtraOffer {
  productId: string
  mailboxes: number
  price: number
  /** "+5 mailboxes" */
  title: string
  /** "$2/year" */
  priceLabel: string
}

export function mailExtraOffers(): MailExtraOffer[] {
  return MAIL_EXTRA_PACKS.map((p) => ({
    ...p,
    title: `+${p.mailboxes} ${p.mailboxes === 1 ? 'mailbox' : 'mailboxes'}`,
    priceLabel: `${formatUsd(p.price)}/year`,
  }))
}

export function mailIncludedLabel(): string {
  return `${MAIL_INCLUDED_MAILBOXES} mailboxes included`
}

// ── Address name ─────────────────────────────────────────────────────────

export const LOCAL_PART_MIN = 3
export const LOCAL_PART_MAX = 30

/** Names that look like a role or a system sender. The backend holds the real list. */
export const RESERVED_LOCAL_PARTS: ReadonlySet<string> = new Set([
  'admin', 'administrator', 'root', 'postmaster', 'abuse', 'hostmaster', 'webmaster',
  'security', 'support', 'help', 'info', 'contact', 'sales', 'billing', 'hello',
  'noreply', 'no-reply', 'mailer-daemon', 'aivory', 'staff', 'team',
])

export type LocalPartProblem = 'empty' | 'too_short' | 'too_long' | 'characters' | 'edges' | 'double_dot' | 'reserved'

export function normalizeLocalPart(raw: string): string {
  return raw.trim().toLowerCase()
}

/** The first thing wrong with `raw` as the part before the @, or `null` when it is fine. */
export function validateLocalPart(raw: string): LocalPartProblem | null {
  const name = normalizeLocalPart(raw)
  if (!name) return 'empty'
  if (name.length < LOCAL_PART_MIN) return 'too_short'
  if (name.length > LOCAL_PART_MAX) return 'too_long'
  if (!/^[a-z0-9._-]+$/.test(name)) return 'characters'
  if (!/^[a-z0-9]/.test(name) || !/[a-z0-9]$/.test(name)) return 'edges'
  if (name.includes('..')) return 'double_dot'
  if (RESERVED_LOCAL_PARTS.has(name)) return 'reserved'
  return null
}

const PROBLEM_MESSAGES: Record<LocalPartProblem, string> = {
  empty: 'Type the name you want before the @.',
  too_short: `Use at least ${LOCAL_PART_MIN} characters.`,
  too_long: `Use at most ${LOCAL_PART_MAX} characters.`,
  characters: 'Use only letters, numbers, dots, dashes and underscores.',
  edges: 'Start and end with a letter or a number.',
  double_dot: 'Two dots in a row are not allowed.',
  reserved: 'That name is reserved. Pick another one.',
}

export function localPartMessage(problem: LocalPartProblem): string {
  return PROBLEM_MESSAGES[problem]
}

export function mailAddress(localPart: string, domain: string = MAIL_DEFAULT_DOMAIN): string {
  return `${normalizeLocalPart(localPart)}@${domain}`
}

// ── Password ─────────────────────────────────────────────────────────────

export const PASSWORD_MIN = 8
export const PASSWORD_MAX = 128

export type PasswordProblem = 'too_short' | 'too_long' | 'blank' | 'mismatch' | 'same_as_name'

/**
 * The first thing wrong with the password a customer chose for a new mailbox,
 * or `null`. Nothing is trimmed or lowercased: spaces count and case matters.
 * "Same as the name" compares against the part before the @ ignoring case.
 */
export function validatePassword(password: string, confirm: string, localPart: string): PasswordProblem | null {
  if (password.length < PASSWORD_MIN) return 'too_short'
  if (password.length > PASSWORD_MAX) return 'too_long'
  if (!password.trim()) return 'blank'
  if (password !== confirm) return 'mismatch'
  const name = normalizeLocalPart(localPart)
  const typed = password.trim().toLowerCase()
  if (name && (typed === name || typed === mailAddress(name))) return 'same_as_name'
  return null
}

const PASSWORD_MESSAGES: Record<PasswordProblem, string> = {
  too_short: `Use at least ${PASSWORD_MIN} characters.`,
  too_long: `Use at most ${PASSWORD_MAX} characters.`,
  blank: 'The password can’t be only spaces.',
  mismatch: 'The two passwords don’t match.',
  same_as_name: 'The password can’t be the same as your address.',
}

export function passwordMessage(problem: PasswordProblem): string {
  return PASSWORD_MESSAGES[problem]
}

/**
 * What the backend answered to an availability check or a claim. `code` is the
 * machine-readable reason when it gave one; `message` is its own wording.
 */
export interface MailRefusal {
  status: number
  code?: string
  message?: string
}

/** A message for a refused check or claim, preferring a clear reason over the raw one. */
export function refusalMessage(r: MailRefusal): string {
  const code = (r.code || '').toLowerCase()
  if (code === 'reserved' || code === 'forbidden_name' || code === 'name_reserved') return PROBLEM_MESSAGES.reserved
  if (code === 'taken' || code === 'already_taken') return 'That address is already taken. Try another name.'
  // 409 is both "taken" and "over quota"; the server's own words tell them apart.
  if (r.status === 409 && !(r.message && !/taken|exist|already|in use/i.test(r.message))) return 'That address is already taken. Try another name.'
  if (code === 'weak_password' || code === 'invalid_password') return `Choose a password of ${PASSWORD_MIN} to ${PASSWORD_MAX} characters.`
  if (code === 'invalid' || code === 'invalid_name') return 'That name is not allowed. Use letters, numbers, dots, dashes or underscores.'
  if (code === 'quota_exceeded') return 'All your mailboxes are in use. Add more mailboxes to claim another address.'
  if (code === 'no_plan' || r.status === 402) return 'Buy the Mail plan first, then choose your address.'
  if (r.status === 401 || r.status === 403) return 'Your session expired. Sign in again.'
  if (r.message) return r.message
  return 'Could not complete that. Try again in a moment.'
}

// ── Status ───────────────────────────────────────────────────────────────

export interface MailAddress {
  address: string
  /** Permanent alias kept after moving to an own domain. */
  alias?: boolean
}

/** What GET /api/v1/mail/status returns (proposed shape; see the PR notes). */
export interface MailStatus {
  active: boolean
  expires_at: string | null
  quota: { used: number; total: number }
  addresses: MailAddress[]
  assistant_active: boolean
}

export function parseMailStatus(raw: unknown): MailStatus | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, any>
  const quota = o.quota && typeof o.quota === 'object' ? o.quota : {}
  const used = Number(quota.used)
  const total = Number(quota.total)
  return {
    active: Boolean(o.active),
    expires_at: typeof o.expires_at === 'string' ? o.expires_at : null,
    quota: {
      used: Number.isFinite(used) ? used : 0,
      total: Number.isFinite(total) ? total : 0,
    },
    addresses: Array.isArray(o.addresses)
      ? o.addresses
          .filter((a: any) => a && typeof a.address === 'string')
          .map((a: any) => ({ address: a.address, alias: Boolean(a.alias) }))
      : [],
    assistant_active: Boolean(o.assistant_active),
  }
}

/** "3 of 15 mailboxes used". */
export function quotaLabel(q: { used: number; total: number }): string {
  return `${q.used} of ${q.total} mailboxes used`
}

export function quotaPercent(q: { used: number; total: number }): number {
  if (q.total <= 0) return 0
  return Math.min(100, Math.round((q.used / q.total) * 100))
}

/** Whole days from `now` to `iso`; negative once past. `null` for a missing or bad date. */
export function daysUntil(iso: string | null, now: Date = new Date()): number | null {
  if (!iso) return null
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return null
  return Math.ceil((t - now.getTime()) / 86_400_000)
}

export function expiryLabel(iso: string | null, now: Date = new Date()): string {
  const days = daysUntil(iso, now)
  if (days === null) return '—'
  const date = new Date(iso as string).toLocaleDateString('en-US', {
    year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC',
  })
  if (days < 0) return `Expired on ${date}`
  if (days <= 30) return `${date} (${days} ${days === 1 ? 'day' : 'days'} left)`
  return date
}

/** Where "Use my own domain" goes: the Mail app's domain setup. */
export function ownDomainUrl(mailAppUrl: string): string {
  return `${mailAppUrl.replace(/\/+$/, '')}/inbox#domains`
}
