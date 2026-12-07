"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { AuthManager } from "@/lib/authManager"
import { SERVICES } from "@/config/services"
import { usePayment } from "@/hooks/usePayment"
import { authedFetch } from "@/lib/deployAuth"
import PromoCodeField from "@/components/payment/PromoCodeField"
import LoadingState from "@/components/dashboard/LoadingState"
import ErrorState from "@/components/dashboard/ErrorState"
import { checkAvailability, claimAddress, fetchMailStatus, type ClaimResult } from "@/lib/mailClient"
import {
  MAIL_ASSISTANT_PRODUCT,
  MAIL_DEFAULT_DOMAIN,
  MAIL_PLAN_PRODUCT,
  expiryLabel,
  localPartMessage,
  mailAddress,
  mailAssistantPriceLabel,
  mailExtraOffers,
  mailIncludedLabel,
  mailPlanPriceLabel,
  normalizeLocalPart,
  ownDomainUrl,
  PASSWORD_MAX,
  PASSWORD_MIN,
  passwordMessage,
  quotaLabel,
  quotaPercent,
  validateLocalPart,
  validatePassword,
  type MailStatus,
} from "@/lib/aivoryMail"
import styles from "@/app/dashboard/dashboard.module.css"

const CARD = "rounded-xl border border-white/[0.07] bg-[#2a2a27] p-6"
const ROW = "rounded-lg border border-white/[0.07] bg-[var(--bg-main)]/50 p-4"
const PRIMARY_BTN =
  "rounded-lg bg-accent px-4 py-2 text-sm font-medium text-on-accent hover:bg-accent-btn-hover transition-colors disabled:opacity-50"
const SECONDARY_BTN =
  "rounded-lg border border-white/[0.1] px-4 py-2 text-sm font-medium text-gray-200 hover:bg-white/5 transition-colors"

type Remote = { name: string; ok: boolean; message?: string }
type Claimed = { address: string | null; imapPassword: string | null }

export default function MailPage() {
  const [ready, setReady] = useState(false)
  const [signedIn, setSignedIn] = useState(false)
  const [status, setStatus] = useState<MailStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  // What the last successful claim returned. Held in memory only, shown once, never stored.
  const [claimed, setClaimed] = useState<Claimed | null>(null)
  const { handlePayment, paymentLoading, paymentError, promoCode, setPromoCode } = usePayment({ fetcher: authedFetch })

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setStatus(await fetchMailStatus())
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load Aivory Mail.")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    const start = async () => {
      if (cancelled) return
      const ok = AuthManager.isAuthenticated()
      setSignedIn(ok)
      setReady(true)
      if (ok) load()
      else setLoading(false)
    }
    start()
    return () => {
      cancelled = true
    }
  }, [load])

  if (!ready || (signedIn && loading && !status)) return <LoadingState />

  if (!signedIn) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-bg-primary">
        <ErrorState message="Please log in to use Aivory Mail" onRetry={() => window.location.reload()} />
      </div>
    )
  }

  if (error && !status) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-bg-primary">
        <ErrorState message={error} onRetry={load} />
      </div>
    )
  }

  const active = Boolean(status?.active)
  const extras = mailExtraOffers()
  // Only what can be bought right now, so a code is checked against those.
  const promoProducts = active
    ? [...extras.map((o) => o.productId), ...(status?.assistant_active ? [] : [MAIL_ASSISTANT_PRODUCT])]
    : [MAIL_PLAN_PRODUCT]
  const promoField = (
    <div className="mt-4 max-w-md">
      <PromoCodeField fetcher={authedFetch} value={promoCode} onChange={setPromoCode} products={promoProducts} disabled={paymentLoading} />
    </div>
  )

  return (
    <div className={`${styles.dashboardContainer} bg-bg-primary`}>
      <h1 className={styles.pageTitle}>Aivory Mail</h1>

      <div className="space-y-6" style={{ gridColumn: "1 / -1" }}>
        {paymentError && (
          <div className="rounded-lg border border-red-500/[0.3] bg-red-500/[0.1] p-3">
            <p className="text-sm text-red-300">{paymentError}</p>
          </div>
        )}

        {claimed && <ClaimedCard claimed={claimed} onDone={() => setClaimed(null)} />}
        {active && status && <StatusCard status={status} />}
        {active && status && status.quota.used < status.quota.total && (
          <ClaimCard
            status={status}
            onClaimed={(r) => {
              setClaimed({ address: r.address, imapPassword: r.imapPassword })
              load()
            }}
          />
        )}

        {/* Plan */}
        {!active && (
          <div className={CARD}>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-medium text-white">Aivory Mail</h2>
                <p className="mt-1 text-sm text-gray-400">
                  Your own address at @{MAIL_DEFAULT_DOMAIN}. Move to your own domain any time; the old address keeps working.
                </p>
                <ul className="mt-3 space-y-1.5">
                  {[mailIncludedLabel(), "Choose your own name before the @", "Keep the address as an alias if you later use your own domain"].map((f) => (
                    <li key={f} className="flex items-center gap-2 text-sm text-gray-300">
                      <span className="text-accent">✓</span>
                      {f}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="text-right">
                <p className="text-2xl font-bold text-white">{mailPlanPriceLabel()}</p>
                <button
                  onClick={() => handlePayment(MAIL_PLAN_PRODUCT, 0, "Aivory Mail (1 year)")}
                  disabled={paymentLoading}
                  className={`${PRIMARY_BTN} mt-3`}
                >
                  {paymentLoading ? "Processing..." : "Buy Aivory Mail"}
                </button>
              </div>
            </div>
            {promoField}
          </div>
        )}

        {/* Add-ons */}
        <div className={CARD}>
          <h2 className="mb-1 text-lg font-medium text-white">Add-ons</h2>
          <p className="mb-4 text-sm text-gray-400">
            {active ? "Add more mailboxes or turn on the assistant." : "Available once you have the Mail plan."}
          </p>
          <div className="grid gap-3">
            {extras.map((offer) => (
              <div key={offer.productId} className={`${ROW} flex items-center justify-between gap-4`}>
                <div>
                  <h3 className="text-base font-medium text-white">{offer.title}</h3>
                  <p className="mt-0.5 text-sm text-gray-400">{offer.priceLabel}</p>
                </div>
                <button
                  onClick={() => handlePayment(offer.productId, offer.price, `Aivory Mail ${offer.title}`)}
                  disabled={!active || paymentLoading}
                  className={PRIMARY_BTN}
                >
                  Add
                </button>
              </div>
            ))}
            <div className={`${ROW} flex items-center justify-between gap-4`}>
              <div>
                <h3 className="text-base font-medium text-white">Aivory Mail Assistant</h3>
                <p className="mt-0.5 text-sm text-gray-400">{mailAssistantPriceLabel()}</p>
                <p className="mt-0.5 text-xs text-gray-500">An agent that reads, sorts and drafts replies in your inbox.</p>
              </div>
              {status?.assistant_active ? (
                <span className="inline-flex items-center rounded-full bg-accent/20 px-3 py-1 text-sm font-medium text-accent">Active</span>
              ) : (
                <button
                  onClick={() => handlePayment(MAIL_ASSISTANT_PRODUCT, 0, "Aivory Mail Assistant")}
                  disabled={!active || paymentLoading}
                  className={PRIMARY_BTN}
                >
                  Turn on
                </button>
              )}
            </div>
          </div>
          {active && promoField}
        </div>
      </div>
    </div>
  )
}

function StatusCard({ status }: { status: MailStatus }) {
  const pct = quotaPercent(status.quota)
  return (
    <div className={CARD}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-medium text-white">Your addresses</h2>
        <a
          href={ownDomainUrl(SERVICES.MAIL_APP)}
          target="_blank"
          rel="noopener noreferrer"
          className={SECONDARY_BTN}
        >
          Use my own domain
        </a>
      </div>

      {status.addresses.length === 0 ? (
        <p className="text-sm text-gray-400">No address yet. Choose one below.</p>
      ) : (
        <ul className="space-y-2">
          {status.addresses.map((a) => (
            <li key={a.address} className={`${ROW} flex items-center justify-between gap-3`}>
              <span className="break-all text-sm text-white">{a.address}</span>
              {a.alias && <span className="shrink-0 rounded-full bg-white/10 px-2.5 py-0.5 text-xs text-gray-300">Alias</span>}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-4 grid grid-cols-1 gap-4 border-t border-white/[0.07] pt-4 sm:grid-cols-2">
        <div>
          <div className="mb-2 flex items-center justify-between">
            <p className="text-xs uppercase tracking-wider text-gray-500">Mailboxes</p>
            <span className="text-sm text-gray-400">{quotaLabel(status.quota)}</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
            <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
          </div>
        </div>
        <div>
          <p className="text-xs uppercase tracking-wider text-gray-500">Valid until</p>
          <p className="mt-1 text-lg font-medium text-white">{expiryLabel(status.expires_at)}</p>
        </div>
      </div>
    </div>
  )
}

function ClaimCard({
  status,
  onClaimed,
}: {
  status: MailStatus
  onClaimed: (r: Extract<ClaimResult, { ok: true }> & { address: string }) => void
}) {
  const [name, setName] = useState("")
  const [password, setPassword] = useState("")
  const [confirm, setConfirm] = useState("")
  const [reveal, setReveal] = useState(false)
  const [remote, setRemote] = useState<Remote | null>(null)
  const [claiming, setClaiming] = useState(false)
  const [claimError, setClaimError] = useState<string | null>(null)

  const local = normalizeLocalPart(name)
  // Format problems are answered here without a request; only a well-formed
  // name goes to the backend, a moment after typing stops.
  const problem = local ? validateLocalPart(local) : null
  const answered = remote?.name === local ? remote : null
  const state: "idle" | "checking" | "ok" | "bad" = !local
    ? "idle"
    : problem
      ? "bad"
      : !answered
        ? "checking"
        : answered.ok
          ? "ok"
          : "bad"
  const message = problem ? localPartMessage(problem) : answered?.message

  const passwordProblem = validatePassword(password, confirm, local)
  // Say what is wrong only once the customer has typed into that field.
  const passwordNote = !password
    ? null
    : passwordProblem === "mismatch"
      ? confirm
        ? passwordMessage("mismatch")
        : null
      : passwordProblem
        ? passwordMessage(passwordProblem)
        : null

  useEffect(() => {
    if (!local || validateLocalPart(local)) return
    let stale = false
    const id = setTimeout(async () => {
      let next: Remote
      try {
        const result = await checkAvailability(local)
        next = result.available ? { name: local, ok: true } : { name: local, ok: false, message: result.message }
      } catch {
        next = { name: local, ok: false, message: "Could not check that name. Try again." }
      }
      if (!stale) setRemote(next)
    }, 400)
    return () => {
      stale = true
      clearTimeout(id)
    }
  }, [local])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (state !== "ok" || passwordProblem || claiming) return
    setClaiming(true)
    setClaimError(null)
    const chosen = password
    try {
      const result = await claimAddress(local, chosen)
      if (result.ok) {
        setName("")
        setRemote(null)
        onClaimed({ ...result, address: result.address ?? mailAddress(local) })
      } else {
        setClaimError(result.message)
      }
    } catch {
      setClaimError("Could not reach Aivory Mail. Try again in a moment.")
    } finally {
      // The password never outlives the request, whatever the answer was.
      setPassword("")
      setConfirm("")
      setReveal(false)
      setClaiming(false)
    }
  }

  const left = status.quota.total - status.quota.used
  return (
    <form onSubmit={submit} className={CARD}>
      <h2 className="text-lg font-medium text-white">Choose an address</h2>
      <p className="mt-1 text-sm text-gray-400">
        {left} {left === 1 ? "mailbox" : "mailboxes"} left. The name can’t be changed later, but it stays as an alias if you move to your own domain.
      </p>

      <label htmlFor="mail-name" className="mt-4 block text-xs uppercase tracking-wider text-gray-500">
        Address
      </label>
      <div className="mt-1 flex max-w-md items-center rounded-lg border border-white/[0.1] bg-[var(--bg-main)]/50 focus-within:border-white/30">
        <input
          id="mail-name"
          value={name}
          onChange={(e) => {
            setName(e.target.value)
            setClaimError(null)
          }}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="yourname"
          aria-invalid={state === "bad"}
          aria-describedby="mail-name-help"
          className="min-w-0 flex-1 bg-transparent px-3 py-2 text-sm text-white outline-none placeholder:text-gray-600"
        />
        <span className="pr-3 text-sm text-gray-500">@{MAIL_DEFAULT_DOMAIN}</span>
      </div>

      <p id="mail-name-help" role="status" className="mt-2 min-h-[1.25rem] text-sm">
        {state === "checking" && <span className="text-gray-400">Checking…</span>}
        {state === "ok" && <span className="text-accent">{mailAddress(local)} is available.</span>}
        {state === "bad" && <span className="text-red-300">{message}</span>}
      </p>

      <div className="mt-2 max-w-md space-y-3">
        <div>
          <label htmlFor="mail-password" className="block text-xs uppercase tracking-wider text-gray-500">
            Password
          </label>
          <div className="mt-1 flex items-center rounded-lg border border-white/[0.1] bg-[var(--bg-main)]/50 focus-within:border-white/30">
            <input
              id="mail-password"
              type={reveal ? "text" : "password"}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value)
                setClaimError(null)
              }}
              autoComplete="new-password"
              spellCheck={false}
              maxLength={PASSWORD_MAX + 1}
              aria-describedby="mail-password-help"
              className="min-w-0 flex-1 bg-transparent px-3 py-2 text-sm text-white outline-none placeholder:text-gray-600"
            />
            <button
              type="button"
              onClick={() => setReveal((v) => !v)}
              aria-pressed={reveal}
              className="px-3 text-xs text-gray-400 hover:text-gray-200"
            >
              {reveal ? "Hide" : "Show"}
            </button>
          </div>
        </div>
        <div>
          <label htmlFor="mail-password-confirm" className="block text-xs uppercase tracking-wider text-gray-500">
            Confirm password
          </label>
          <input
            id="mail-password-confirm"
            type={reveal ? "text" : "password"}
            value={confirm}
            onChange={(e) => {
              setConfirm(e.target.value)
              setClaimError(null)
            }}
            autoComplete="new-password"
            spellCheck={false}
            maxLength={PASSWORD_MAX + 1}
            className="mt-1 w-full rounded-lg border border-white/[0.1] bg-[var(--bg-main)]/50 px-3 py-2 text-sm text-white outline-none focus:border-white/30"
          />
        </div>
        <p id="mail-password-help" role="status" className="min-h-[1.25rem] text-sm">
          {passwordNote ? (
            <span className="text-red-300">{passwordNote}</span>
          ) : (
            <span className="text-gray-500">
              {PASSWORD_MIN} to {PASSWORD_MAX} characters. This is the password you sign in to Aivory Mail with.
            </span>
          )}
        </p>
      </div>

      {claimError && (
        <div className="mt-2 rounded-lg border border-red-500/[0.3] bg-red-500/[0.1] p-3">
          <p className="text-sm text-red-300">{claimError}</p>
        </div>
      )}

      <button type="submit" disabled={state !== "ok" || Boolean(passwordProblem) || claiming} className={`${PRIMARY_BTN} mt-3`}>
        {claiming ? "Claiming..." : "Claim address"}
      </button>
    </form>
  )
}

/** Shown once after a claim. The one-time IMAP password lives only in this component's props. */
function ClaimedCard({ claimed, onDone }: { claimed: Claimed; onDone: () => void }) {
  const [copied, setCopied] = useState<"idle" | "done" | "failed">("idle")
  const codeRef = useRef<HTMLElement>(null)

  const copy = async () => {
    if (!claimed.imapPassword) return
    try {
      await navigator.clipboard.writeText(claimed.imapPassword)
      setCopied("done")
    } catch {
      // The browser refused clipboard access: select the text so Ctrl/Cmd+C works.
      setCopied("failed")
      const el = codeRef.current
      if (el) {
        const range = document.createRange()
        range.selectNodeContents(el)
        const sel = window.getSelection()
        sel?.removeAllRanges()
        sel?.addRange(range)
      }
    }
  }

  return (
    <div className={CARD} role="status">
      <h2 className="text-lg font-medium text-white">Your address is ready</h2>
      {claimed.address && <p className="mt-2 break-all text-base text-white">{claimed.address}</p>}
      <p className="mt-1 text-sm text-gray-400">Sign in to Aivory Mail with this address and the password you just created.</p>

      {claimed.imapPassword && (
        <div className="mt-4 rounded-lg border border-yellow-500/[0.3] bg-yellow-500/[0.08] p-4">
          <p className="text-sm font-medium text-yellow-200">Password for email apps (IMAP)</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code ref={codeRef} className="break-all rounded bg-black/30 px-2 py-1 text-sm text-white">{claimed.imapPassword}</code>
            <button type="button" onClick={copy} className={SECONDARY_BTN}>
              {copied === "done" ? "Copied" : "Copy"}
            </button>
          </div>
          {copied === "failed" && (
            <p className="mt-2 text-xs text-yellow-200">Couldn’t copy automatically. The password is selected: press Ctrl+C (⌘C on Mac).</p>
          )}
          <p className="mt-2 text-xs text-yellow-200/80">
            This is shown only once and can’t be shown again. Copy it now if you want to use the address in a mail app.
          </p>
        </div>
      )}

      <button type="button" onClick={onDone} className={`${PRIMARY_BTN} mt-4`}>
        {claimed.imapPassword ? "I’ve saved it" : "Done"}
      </button>
    </div>
  )
}
