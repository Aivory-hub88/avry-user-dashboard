"use client"

import Link from "next/link"
import { useSyncExternalStore } from "react"
import { AuthManager } from "@/lib/authManager"
import { sayEn, type Say } from "@/lib/say"
import type { DealStage } from "@/lib/crmClient"

export type Account = { name: string; email: string; company: string }

const noSubscribe = () => () => {}
const SERVER_ACCOUNT: Account = { name: "", email: "", company: "" }
let cachedAccount: { key: string; value: Account } | null = null

/** One stable object per user, because useSyncExternalStore compares snapshots by identity. */
function readAccount(): Account {
  const u = AuthManager.getUser() as { name?: string; email?: string; company_name?: string } | null
  const key = `${u?.name ?? ""}|${u?.email ?? ""}|${u?.company_name ?? ""}`
  if (cachedAccount?.key === key) return cachedAccount.value
  const email = u?.email ?? ""
  const value = { name: u?.name || email.split("@")[0] || "Account", email, company: u?.company_name ?? "" }
  cachedAccount = { key, value }
  return value
}

/** Who is signed in (empty on the server render, filled in on the client). */
export function useAccount(): Account {
  return useSyncExternalStore(noSubscribe, readAccount, () => SERVER_ACCOUNT)
}

/** Small pieces shared by the iOS CRM and Deal screens (desktop/aivory-ios-design: CRM, Deal). */

export const card = "ios-glass rounded-[18px] border border-[rgb(214_234_240/0.09)] bg-[#141b1e]"

const TILES = [
  "radial-gradient(circle at 88% 94%,#e8a850 0%,transparent 62%),linear-gradient(160deg,#e58a5c,#a8431f)",
  "radial-gradient(circle at 88% 94%,#c97248 0%,transparent 62%),linear-gradient(160deg,#5f8795,#2b4a55)",
  "radial-gradient(circle at 88% 94%,#e6b49c 0%,transparent 62%),linear-gradient(160deg,#aab9bf,#617880)",
  "radial-gradient(circle at 88% 94%,#c98f3f 0%,transparent 62%),linear-gradient(160deg,#478274,#1f443f)",
  "radial-gradient(circle at 88% 94%,#b85f37 0%,transparent 62%),linear-gradient(160deg,#536b80,#22343f)",
]

/** The same record always gets the same tile colour. */
export function tileFor(key: string): string {
  let h = 0
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0
  return TILES[h % TILES.length]
}

export function Tile({ id, size = 36, children }: { id: string; size?: number; children: React.ReactNode }) {
  return (
    <span
      aria-hidden="true"
      className="flex shrink-0 items-center justify-center text-white"
      style={{
        width: size,
        height: size,
        borderRadius: "32%",
        background: tileFor(id),
        boxShadow: "inset 0 1px 0 rgba(255,255,255,0.4), 0 6px 14px -8px rgba(0,0,0,0.6)",
      }}
    >
      {children}
    </span>
  )
}

export function Initials({ name }: { name: string }) {
  const p = name.trim().split(/\s+/)
  const t = ((p[0]?.[0] ?? "") + (p.length > 1 ? (p[p.length - 1]?.[0] ?? "") : "")).toUpperCase()
  return (
    <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#26343a] text-xs font-bold text-[#f3f5f5]">
      {t}
    </span>
  )
}

export function Row({
  lead,
  title,
  sub,
  right,
  actions,
  href,
  wrap,
}: {
  lead: React.ReactNode
  title: string
  sub: string
  /** Plain content at the end of the row; part of the link. */
  right?: React.ReactNode
  /** Buttons at the end of the row. Kept outside the link: a link inside a link never opens (the outer one cancels it). */
  actions?: React.ReactNode
  href?: string
  /** Show the whole title instead of cutting it to one line. */
  wrap?: boolean
}) {
  const body = (
    <>
      {lead}
      <span className="min-w-0 flex-1">
        <span className={`block text-[14px] font-medium text-[#f3f5f5] ${wrap ? "whitespace-pre-wrap break-words leading-snug" : "truncate"}`}>{title}</span>
        <span className="block truncate text-xs text-[#9aabb1]">{sub}</span>
      </span>
      {right}
    </>
  )
  const line = "border-b border-[rgb(214_234_240/0.09)] last:border-b-0"
  const inner = `flex min-w-0 flex-1 gap-3 py-[13px] text-left text-[#f3f5f5] ${wrap ? "items-start" : "items-center"}`
  return (
    <div className={`flex w-full items-center gap-3 ${line}`}>
      {href ? (
        <Link href={href} className={inner} style={{ textDecoration: "none" }}>
          {body}
        </Link>
      ) : (
        <div className={inner}>{body}</div>
      )}
      {actions}
    </div>
  )
}

export function RoundButton({ label, children, onClick, href }: { label: string; children: React.ReactNode; onClick?: () => void; href?: string | null }) {
  const cls =
    "flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[rgb(214_234_240/0.09)] bg-[rgb(214_234_240/0.05)] text-[rgb(235_243_245/0.74)] active:scale-[0.97]"
  return href ? (
    <a href={href} aria-label={label} className={cls}>
      {children}
    </a>
  ) : (
    <button type="button" aria-label={label} onClick={onClick} className={cls}>
      {children}
    </button>
  )
}

export function CallIcon() {
  return (
    <svg width="19" height="19" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M5 4h4l2 5-2.500 1.500a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2z"
      />
    </svg>
  )
}

export function Screen({ title, text, action }: { title: string; text: string; action?: { label: string; run: () => void } }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-8 pb-16 text-center">
      <p className="text-[20px] font-semibold tracking-tight text-white/90">{title}</p>
      <p className="mt-1.5 max-w-[280px] text-[15px] leading-snug text-white/50">{text}</p>
      {action && (
        <button type="button" onClick={action.run} className="mt-5 h-11 rounded-full bg-white/[0.1] px-6 text-[15px] font-medium text-white active:scale-[0.97]">
          {action.label}
        </button>
      )}
    </div>
  )
}

/** "$18,400": the symbol for the deal's currency, no decimals; falls back to the code if the currency is not valid. */
export function money(v: number, currency: string | null): string {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: currency || "USD", maximumFractionDigits: 0 }).format(v)
  } catch {
    return `${currency ?? ""} ${v.toLocaleString("en-US")}`.trim()
  }
}

/** A deal stage in the chosen language. */
export function stageLabel(stage: DealStage, say: Say): string {
  return {
    lead: say("Lead", "Prospek"),
    qualified: say("Qualified", "Terkualifikasi"),
    proposal: say("Proposal", "Penawaran"),
    won: say("Won", "Menang"),
    lost: say("Lost", "Kalah"),
  }[stage]
}

/** "4 min ago", "9 d ago". */
export function ago(iso: string | null, say: Say = sayEn): string {
  if (!iso) return ""
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000))
  if (!Number.isFinite(min)) return ""
  if (min < 1) return say("just now", "baru saja")
  if (min < 60) return say(`${min} min ago`, `${min} mnt lalu`)
  const h = Math.round(min / 60)
  if (h < 24) return say(`${h} h ago`, `${h} jam lalu`)
  const d = Math.round(h / 24)
  return say(`${d} d ago`, `${d} hari lalu`)
}

/** The design's switch (Settings.html): a 51×31 track in a 44pt-high touch target. */
export function Switch({ label, on, disabled, onChange }: { label: string; on: boolean; disabled?: boolean; onChange: (next: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={on}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className="flex h-11 w-[51px] flex-none items-center border-0 bg-transparent p-0 disabled:opacity-50"
    >
      <span
        className="flex h-[31px] w-[51px] box-border rounded-full p-[2px] transition-colors"
        style={{ background: on ? "#4f717c" : "rgb(214 234 240 / 0.16)", justifyContent: on ? "flex-end" : "flex-start" }}
      >
        <span className="h-[27px] w-[27px] rounded-full bg-white shadow-[0_1px_4px_rgba(0,0,0,0.3)]" />
      </span>
    </button>
  )
}
