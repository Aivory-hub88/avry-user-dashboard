"use client"

/**
 * Settings in the iOS app. Follows desktop/aivory-ios-design (Settings.html): back to Console, the
 * account, language, sign out, plus a "More" list (not in the design) so the web menu's other pages
 * stay reachable now that the account button no longer opens that menu. The design's Appearance and Face ID rows are left out
 * on purpose: the dashboard has no light theme, and Face ID needs the native side (LocalAuthentication)
 * that is not built yet. A switch that stores nothing would be a lie. Notifications are real: the
 * switches register this device with the backend through the shell's push command (lib/iosPush.ts).
 */
import { useCallback, useState, useSyncExternalStore } from "react"
import Link from "next/link"
import { useLocaleContext } from "@/hooks/useLocale"
import { Initials, Switch, card, useAccount } from "@/components/app/iosUi"
import { logout } from "@/lib/auth"
import {
  PUSH_KINDS,
  disablePush,
  enablePush,
  pushEnabled,
  pushSupported,
  setPushKinds,
  storedKinds,
  type PushKind,
} from "@/lib/iosPush"

const LANGUAGES = [
  { id: "en", label: "English" },
  { id: "id", label: "Bahasa Indonesia" },
] as const

/** The web menu's pages that have no tab in the dock. They open as the website's own pages inside the app. */
const MORE = [
  { href: "/overview", label: "Overview" },
  { href: "/agents", label: "Agents" },
  { href: "/workflows", label: "Workflows" },
  { href: "/templates", label: "Automation Templates" },
  { href: "/integrations", label: "Integrations" },
  { href: "/logs", label: "Execution Logs" },
  { href: "/diagnostics", label: "Diagnostics" },
  { href: "/blueprint", label: "Blueprint" },
  { href: "/roadmap", label: "Roadmap" },
]

const KIND_LABELS: Record<PushKind, string> = {
  approvals: "Approvals waiting",
  runs: "Failed missions",
  mentions: "Mentions in rooms",
}

function noSubscribe() {
  return () => {}
}

/** Notification switches: the master one registers this device, the rest choose what is sent. */
function Notifications() {
  const supported = useSyncExternalStore(noSubscribe, pushSupported, () => false)
  const [enabled, setEnabled] = useState(() => pushEnabled())
  const [kinds, setKinds] = useState<PushKind[]>(() => storedKinds())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const run = useCallback(async (work: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await work()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Try again.")
    } finally {
      setBusy(false)
    }
  }, [])

  if (!supported) return null

  const toggleMaster = (next: boolean) =>
    run(async () => {
      if (next) await enablePush(kinds)
      else await disablePush()
      setEnabled(next)
    })

  const toggleKind = (kind: PushKind, next: boolean) =>
    run(async () => {
      const updated = PUSH_KINDS.filter((k) => (k === kind ? next : kinds.includes(k)))
      await setPushKinds(updated)
      setKinds(updated)
    })

  return (
    <>
      <Label>Notifications</Label>
      <div className={`${card} px-4`}>
        <div className={`flex min-h-[52px] items-center justify-between gap-3 ${enabled ? "border-b border-[rgb(214_234_240/0.09)]" : ""}`}>
          <span className="text-sm text-[#f3f5f5]">Push notifications</span>
          <Switch label="Push notifications" on={enabled} disabled={busy} onChange={toggleMaster} />
        </div>
        {enabled &&
          PUSH_KINDS.map((k) => (
            <div key={k} className="flex min-h-[52px] items-center justify-between gap-3 border-b border-[rgb(214_234_240/0.09)] last:border-b-0">
              <span className="text-sm text-[#f3f5f5]">{KIND_LABELS[k]}</span>
              <Switch label={KIND_LABELS[k]} on={kinds.includes(k)} disabled={busy} onChange={(next) => toggleKind(k, next)} />
            </div>
          ))}
      </div>
      {error && <p className="m-0 px-1 text-xs text-[#eea079]">{error}</p>}
    </>
  )
}

function Label({ children }: { children: React.ReactNode }) {
  return <div className="px-1 pt-2 text-xs text-[#9aabb1]">{children}</div>
}

export default function IosSettings() {
  const who = useAccount()
  const { locale, setLocale } = useLocaleContext()

  return (
    <div data-ios-screen className="mx-auto flex min-h-0 w-full max-w-[640px] flex-1 flex-col">
      <header className="px-5 pb-1.5" style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 6px)" }}>
        <Link href="/console" className="inline-flex min-h-11 items-center gap-1 text-sm text-[#9aabb1]" style={{ textDecoration: "none" }}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" />
          </svg>
          Console
        </Link>
        <div className="flex items-center gap-[11px]">
          <span className="ios-header__tile" aria-hidden="true">
            <svg width="19" height="19" viewBox="0 0 24 24">
              <path fill="none" stroke="currentColor" strokeWidth="2.200" strokeLinecap="round" strokeLinejoin="round" strokeOpacity=".55" d="M4 7h16M4 17h16" />
              <circle fill="currentColor" cx="9" cy="7" r="3.200" />
              <circle fill="currentColor" cx="15" cy="17" r="3.200" />
            </svg>
          </span>
          <h1 className="m-0 text-[24px] font-light tracking-[-0.02em] text-[#f3f5f5]">Settings</h1>
        </div>
      </header>

      <main className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-auto px-4 pb-4 pt-2">
        <div className={`${card} px-4`}>
          <div className="flex items-center gap-3 py-[13px]">
            <Initials name={who.name} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium text-[#f3f5f5]">{who.name}</div>
              <div className="truncate text-xs text-[#9aabb1]">{[who.email, who.company].filter(Boolean).join(" · ")}</div>
            </div>
          </div>
        </div>

        <Label>Language</Label>
        <div role="group" aria-label="Language" className="ios-glass-seg flex gap-1 rounded-full border border-[rgb(214_234_240/0.09)] bg-black/30 p-[3px]">
          {LANGUAGES.map((l) => (
            <button
              key={l.id}
              type="button"
              aria-pressed={locale === l.id}
              onClick={() => setLocale(l.id)}
              className={`min-h-[38px] flex-1 rounded-full text-xs font-bold ${locale === l.id ? "bg-[#f3f5f5] text-[#141a1d]" : "text-[#9aabb1]"}`}
            >
              {l.label}
            </button>
          ))}
        </div>

        <Notifications />

        <Label>More</Label>
        <nav aria-label="More" className={`${card} px-4`}>
          {MORE.map((m) => (
            <Link
              key={m.href}
              href={m.href}
              className="flex min-h-[52px] items-center justify-between gap-3 border-b border-[rgb(214_234_240/0.09)] text-sm text-[#f3f5f5] last:border-b-0"
              style={{ textDecoration: "none" }}
            >
              {m.label}
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#9aabb1" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M9 5l7 7-7 7" />
              </svg>
            </Link>
          ))}
        </nav>

        <button
          type="button"
          onClick={() => logout()}
          className="mt-2 flex min-h-[50px] items-center justify-center rounded-2xl border border-[rgb(214_234_240/0.09)] bg-[rgb(214_234_240/0.05)] text-sm font-bold text-[#eea079] active:scale-[0.97]"
        >
          Sign out
        </button>
      </main>
    </div>
  )
}
