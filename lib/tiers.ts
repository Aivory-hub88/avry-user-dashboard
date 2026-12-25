/**
 * lib/tiers.ts
 *
 * Server-safe, pure source of truth for the paid-tier set and the super-admin
 * account rule that gate the product dashboard and the Composio integration.
 *
 * These constants and predicates previously lived in
 * `hooks/useDashboardAccess.ts` (marked `'use client'`). Importing a client
 * module into a server route handler is fragile, so the shared rules are
 * extracted here with NO `'use client'` directive and NO browser globals —
 * safe to import from both the client hook and server route handlers, keeping a
 * single source of truth for the paid-tier set.
 *
 * Requirements: 3.2, 3.3, 3.4
 */

/**
 * Tiers permitted to use the paid features (operational dashboard + Composio
 * integration):
 *   snapshot    — bought Deep Diagnostic ($79)
 *   blueprint   — bought Blueprint+Roadmap ($249) or Full Stack ($299)
 *   operational — subscription $20/mo
 *   business    — subscription $99/mo
 *   enterprise  — subscription, sales-assisted
 * plus the pre-rebrand aliases `foundation` and `pro`, which older
 * `identity.user_tiers` rows still carry. `free` and any unknown tier are not
 * paid.
 *
 * The prices quoted above are the published ones; the previous version of this
 * comment still said $20 and $44, figures that had not been charged for some
 * time.
 */
export const PAID_TIERS = [
  'snapshot',
  'blueprint',
  'operational',
  'business',
  'enterprise',
  // Pre-rebrand aliases — still paid, still honoured.
  'foundation',
  'pro',
] as const

export type PaidTier = (typeof PAID_TIERS)[number]

/**
 * Subscription tiers, ascending. Mirrors `CANONICAL_TIERS` in the backend's
 * `app/services/tiers.py` — these are the same strings the marketing site
 * posts to checkout, avry-payments prices from, and the backend stores.
 */
export const SUBSCRIPTION_TIERS = ['operational', 'business', 'enterprise'] as const

export type SubscriptionTier = (typeof SUBSCRIPTION_TIERS)[number]

/** Pre-rebrand tier ids -> their canonical replacement. Read-only. */
export const TIER_ALIASES: Readonly<Record<string, SubscriptionTier>> = Object.freeze({
  foundation: 'operational',
  pro: 'business',
  acceleration: 'business',
  intelligence: 'enterprise',
})

/**
 * Customer-facing plan names — the one place the dashboard spells them, so it
 * cannot disagree with the pricing page or the Midtrans invoice.
 */
export const TIER_DISPLAY_NAMES: Readonly<Record<SubscriptionTier, string>> = Object.freeze({
  operational: 'Operational',
  business: 'Business',
  enterprise: 'Enterprise',
})

/**
 * Published monthly price in USD.
 *
 * `enterprise` is absent because it is sales-assisted and no figure is
 * published. These must equal `SUBSCRIPTION_PRODUCTS` in the marketing site's
 * `src/lib/pricing.ts` and `FIXED_PRICES_USD` in avry-payments' `pricing.py`:
 * the checkout call sends only a product id and the server prices it, so a
 * figure shown here that differs from the server's is one we advertise and
 * never collect.
 */
export const TIER_MONTHLY_PRICE_USD: Readonly<Record<string, number>> = Object.freeze({
  operational: 15,
  business: 75,
})

/**
 * Annual billing: twelve months paid up front at the monthly price times
 * twelve, less ANNUAL_DISCOUNT_PERCENT (which must match avry-payments). These are separate products (avry-payments prices them, avry-backend
 * grants 365 days of the same tier), mirroring the marketing site's Operating
 * Plan toggle.
 */
export const ANNUAL_BILLING_MONTHS = 12
export const ANNUAL_DISCOUNT_PERCENT = 10
export const TIER_ANNUAL_PRODUCT: Readonly<Record<string, string>> = Object.freeze({
  operational: 'operational_annual',
  business: 'business_annual',
})

/**
 * Aivory Mail. Prices are what avry-payments charges for these product ids
 * (`mail_annual`, `mail_extra_*`, `mail_assistant`); the checkout call sends only
 * the id, so a figure here that differs from the server's is advertised and
 * never collected. USD, annual unless noted.
 */
export const MAIL_ANNUAL_PRICE_USD = 15
export const MAIL_INCLUDED_MAILBOXES = 15
export const MAIL_ASSISTANT_MONTHLY_PRICE_USD = 5
/** Extra mailboxes, bought per year: product id -> mailboxes added and price. */
export const MAIL_EXTRA_PACKS: ReadonlyArray<{ productId: string; mailboxes: number; price: number }> = Object.freeze([
  { productId: 'mail_extra_1', mailboxes: 1, price: 1 },
  { productId: 'mail_extra_5', mailboxes: 5, price: 5 },
  { productId: 'mail_extra_10', mailboxes: 10, price: 9 },
])
export const MAIL_STORAGE_PACK = Object.freeze({ productId: 'mail_storage_50', storageGb: 50, price: 12 })

/**
 * One-time Complete Transformation Package (product `ai_fullstack`) — the
 * same $99 the settings page sells, and it includes the first month of the
 * Business plan. Used by the Deep Diagnostic's required-investment estimate.
 */
export const FULLSTACK_PACKAGE_PRICE_USD = 99
export const FULLSTACK_INCLUDED_PLAN_MONTHS = 1

/** The cheaper package (`ai_starter`), the lowest price that includes a Blueprint. */
export const STARTER_PACKAGE_PRICE_USD = 79

/**
 * People an account can have across the workspaces it owns, the owner
 * included. Must equal `SEAT_LIMITS` in the backend's `app/services/tiers.py`
 * and the marketing site's plan cards (1 seat / 5 seats / Custom seats (15+)).
 * Enterprise is a contract: `identity.user_tiers.seat_limit` overrides 15.
 * An account with no live subscription has one seat, itself.
 */
export const TIER_SEAT_LIMIT: Readonly<Record<SubscriptionTier, number>> = Object.freeze({
  operational: 1,
  business: 5,
  enterprise: 15,
})
export const NO_PLAN_SEAT_LIMIT = 1

/**
 * Monthly Intelligence Credit allowance per tier.
 *
 * Must equal `TIER_ALLOWANCES` in the backend's `app/services/tiers.py`, which
 * is what is actually granted. A credit is a slice of LLM spend, not a
 * message: see `TOKENS_PER_CREDIT`.
 */
export const TIER_CREDIT_ALLOWANCE: Readonly<Record<SubscriptionTier, number>> = Object.freeze({
  operational: 1500,
  business: 7500,
  enterprise: 90000,
})

/**
 * Tokens one Intelligence Credit buys on DeepSeek V4.1 Flash, at peak and
 * off-peak rates. Mirrors `TOKENS_PER_CREDIT_PEAK/OFFPEAK` in the backend's
 * `app/services/tiers.py`, which also returns them with the credit status.
 */
export const TOKENS_PER_CREDIT = Object.freeze({ peak: 17250, offpeak: 26700 })

/** "≈ 26M–40M AI tokens / month" (Operational, 1,500 credits) for a monthly credit allowance (peak–off-peak). */
export function monthlyTokenRange(credits: number): string {
  const m = (n: number) => `${Math.round(n / 1e6)}M`
  return `≈ ${m(credits * TOKENS_PER_CREDIT.peak)}–${m(credits * TOKENS_PER_CREDIT.offpeak)} AI tokens / month`
}

/**
 * Intelligence Credit top-up packs, in published order. Must equal
 * `CREDIT_PACKS_USD` in avry-payments' `app/services/pricing.py` and
 * `CREDIT_PACK_DEFINITIONS` in the landing site's `src/lib/pricing.ts`: the
 * gateway prices every order from its own table and accepts no amount from
 * the browser, so a figure shown here that differs is one we never collect.
 */
export const CREDIT_PACKS: ReadonlyArray<{ credits: number; price: number; popular?: boolean }> = Object.freeze([
  { credits: 1000, price: 15 },
  { credits: 1700, price: 25 },
  { credits: 3500, price: 50 },
  { credits: 7200, price: 100, popular: true },
  { credits: 11000, price: 150 },
  { credits: 18500, price: 250 },
  { credits: 37500, price: 500 },
  { credits: 76000, price: 1000 },
])

/**
 * Resolve any tier string (canonical, pre-rebrand alias, or cased) onto a
 * canonical subscription tier, or `null` when it names no subscription at all
 * (`free`, the one-time `snapshot`/`blueprint` grants, or an unknown value).
 */
export function toSubscriptionTier(tier: string | null | undefined): SubscriptionTier | null {
  if (!tier) return null
  const key = tier.trim().toLowerCase()
  const canonical = TIER_ALIASES[key] ?? key
  return (SUBSCRIPTION_TIERS as readonly string[]).includes(canonical)
    ? (canonical as SubscriptionTier)
    : null
}

/**
 * `account_type` (or `role`) values that bypass the paid-tier gate (Super_Admin).
 * Mirrors `ADMIN_ACCOUNT_TYPES` in `lib/authManager.ts` for legacy parity.
 */
export const ADMIN_ACCOUNT_TYPES = ['superadmin', 'admin', 'employee'] as const

/**
 * Distributor-partner accounts, created from the admin dashboard. They hold a
 * regular Enterprise entitlement (free for the months the admin granted, then
 * a paid subscription), so every tier gate treats them like any customer on
 * that plan. They are not staff: no admin powers, no paid-tier bypass.
 */
export const PARTNER_ACCOUNT_TYPE = 'partner'

/**
 * Whether the account may deploy into, or read workflows from, Aivory's own
 * self-hosted n8n instance (N8N_BASE_URL / N8N_API_KEY). Superadmins only —
 * it exists for battle-testing. Every other account, partners included,
 * brings its own n8n.
 *
 * Pass the `account_type` claim from the verified JWT, never a value the
 * browser stored.
 */
export function canUseAivoryN8nInstance(accountType: string | null | undefined): boolean {
  return accountType === 'superadmin'
}

/**
 * True when `tier` (compared lowercased) is a member of `PAID_TIERS`.
 *
 * Matches the existing `useDashboardAccess.isPaidTier` semantics exactly:
 * lowercase compare, no trim — a padded value such as `' pro '` is NOT paid.
 */
export function isPaidTier(tier: string | null | undefined): boolean {
  if (!tier) return false
  return (PAID_TIERS as readonly string[]).includes(tier.toLowerCase())
}

/**
 * True when the account is a Super_Admin, i.e. its `account_type` or `role` is
 * one of `ADMIN_ACCOUNT_TYPES`.
 *
 * Mirrors `isAdminUser` in `lib/authManager.ts`: membership is checked with an
 * exact (case-sensitive) comparison, and either field can grant the bypass.
 */
export function isSuperAdminAccount(
  accountType?: string | null,
  role?: string | null,
): boolean {
  const types = ADMIN_ACCOUNT_TYPES as readonly string[]
  return (
    (typeof accountType === 'string' && types.includes(accountType)) ||
    (typeof role === 'string' && types.includes(role))
  )
}

/**
 * Every Aivory account is paid; there is no free plan. An account with no live
 * plan (a lapsed subscription, a partner whose free months ended) is "not
 * activated" until it pays. Internally that state is still the tier value
 * `free`, because every gate across the services compares against it, but it
 * must never be shown to anyone as a "Free" plan or account.
 */
export const NOT_ACTIVATED_LABEL = 'Not activated'
export const NOT_ACTIVATED_HINT = 'Activates once you pay'

const ONE_TIME_LABELS: Readonly<Record<string, string>> = Object.freeze({
  snapshot: 'Analysis',
  blueprint: 'Blueprint',
})

/** Whether the account currently holds something paid (or is staff/demo). */
export function isActivated(
  tier: string | null | undefined,
  accountType?: string | null,
): boolean {
  if (isSuperAdminAccount(accountType)) return true
  if (accountType === 'demo') return true
  return isPaidTier(tier)
}

/** The plan name to show for an account. Never "Free". */
export function planLabel(tier: string | null | undefined, accountType?: string | null): string {
  if (isSuperAdminAccount(accountType)) return 'Admin'
  if (accountType === 'demo') return 'Demo'
  if (!isPaidTier(tier)) return NOT_ACTIVATED_LABEL
  if (accountType === PARTNER_ACCOUNT_TYPE) return 'Partner'
  const subscription = toSubscriptionTier(tier)
  if (subscription) return TIER_DISPLAY_NAMES[subscription]
  return ONE_TIME_LABELS[(tier ?? '').toLowerCase()] ?? NOT_ACTIVATED_LABEL
}

/** The account kind to show. The internal `free` / `paid` / `user` values all
 *  read as an ordinary customer account. */
export function accountTypeLabel(accountType: string | null | undefined): string {
  if (isSuperAdminAccount(accountType)) return 'Admin'
  if (accountType === PARTNER_ACCOUNT_TYPE) return 'Partner'
  if (accountType === 'demo') return 'Demo'
  return 'Customer'
}
