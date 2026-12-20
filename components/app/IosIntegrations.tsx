"use client"

/**
 * Integrations in the iOS app: the same connections and apps as the website's table and card grid,
 * as flat rows that fit a phone. Back to Settings, what is connected (with Reconnect / Revoke under
 * each), then what can be connected. The logic stays in app/integrations/page.tsx; this only draws it.
 */
import Image from "next/image"
import Link from "next/link"
import { useState, type ReactNode } from "react"
import { asset } from "@/lib/asset"
import { card } from "@/components/app/iosUi"
import type { AivoryApp, AivoryConnection } from "@/types/integrations"

const quiet = "rgb(214 234 240 / 0.09)"

function AppIcon({ app, fallback }: { app?: AivoryApp; fallback: string }) {
  return (
    <span
      aria-hidden="true"
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-[#1d272b] text-lg"
    >
      {app?.iconPath ? <Image src={asset(app.iconPath)} alt="" width={24} height={24} /> : (app?.icon ?? fallback)}
    </span>
  )
}

function Label({ children }: { children: ReactNode }) {
  return <div className="px-1 pt-2 text-xs text-[#9aabb1]">{children}</div>
}

const STATUS: Record<AivoryConnection["status"], { label: string; color: string }> = {
  connected: { label: "Connected", color: "#9aabb1" },
  needs_reauth: { label: "Needs re-auth", color: "#eea079" },
  revoked: { label: "Revoked", color: "#9aabb1" },
}

export interface IosIntegrationsProps {
  title: string
  labels: { connected: string; available: string; none: string; loading: string; reconnect: string; revoke: string; connect: string; addAnother: string }
  apps: AivoryApp[]
  connections: AivoryConnection[]
  loadingApps: boolean
  loadingConns: boolean
  connectedAppIds: Set<string>
  feedback: { type: "success" | "error"; message: string } | null
  onDismissFeedback: () => void
  onReconnect: (c: AivoryConnection) => void
  onRevoke: (c: AivoryConnection) => void
  onConnectManual: (app: AivoryApp) => void
  /** The OAuth start button for an app, drawn with the class it is given. */
  renderOAuth: (app: AivoryApp, className: string) => ReactNode
}

export default function IosIntegrations(p: IosIntegrationsProps) {
  // No window.confirm on iOS: Revoke asks again in place before it does anything.
  const [confirming, setConfirming] = useState<string | null>(null)
  const action = "inline-flex min-h-9 items-center rounded-[10px] px-3 text-[13px] text-[#f3f5f5] bg-[rgb(214_234_240/0.08)] active:opacity-70"

  return (
    <div data-ios-screen className="mx-auto flex min-h-0 w-full max-w-[640px] flex-1 flex-col">
      <header className="px-5 pb-1.5" style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 6px)" }}>
        <Link href="/settings" className="inline-flex min-h-11 items-center gap-1 text-sm text-[#9aabb1]" style={{ textDecoration: "none" }}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" />
          </svg>
          Settings
        </Link>
        <h1 className="m-0 text-[24px] font-light tracking-[-0.02em] text-[#f3f5f5]">{p.title}</h1>
      </header>

      <main className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-auto px-4 pb-28 pt-2">
        {p.feedback && (
          <div className="flex items-start justify-between gap-3 px-1 text-[13px]" style={{ color: p.feedback.type === "error" ? "#eea079" : "#9aabb1" }} role="status">
            <span>{p.feedback.message}</span>
            <button type="button" onClick={p.onDismissFeedback} aria-label="Dismiss" className="-mr-2 flex h-8 w-8 shrink-0 items-center justify-center text-lg text-[#9aabb1]">
              ×
            </button>
          </div>
        )}

        <Label>{p.labels.connected}</Label>
        {p.loadingConns ? (
          <p className="m-0 px-1 text-sm text-[#9aabb1]">{p.labels.loading}</p>
        ) : p.connections.length === 0 ? (
          <p className="m-0 px-1 text-sm text-[#9aabb1]">{p.labels.none}</p>
        ) : (
          <div className={`${card} px-4`}>
            {p.connections.map((c) => {
              const app = p.apps.find((a) => a.id === c.appId)
              const who = c.authType === "oauth" && c.accountIdentifier ? c.accountIdentifier : c.displayName
              const st = STATUS[c.status]
              const reauth = c.status === "needs_reauth"
              return (
                <div key={c.id} className="border-b py-3 last:border-b-0" style={{ borderColor: quiet }}>
                  <div className="flex items-center gap-3">
                    <AppIcon app={app} fallback={c.appIcon} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[15px] text-[#f3f5f5]">{c.appName}</div>
                      <div className="truncate text-xs text-[#9aabb1]">{who}</div>
                    </div>
                    <span className="shrink-0 text-xs" style={{ color: st.color }}>{st.label}</span>
                  </div>
                  <div className="mt-2.5 flex gap-2 pl-[52px]">
                    <button type="button" className={action} style={reauth ? { background: "#f3f5f5", color: "#141a1d", fontWeight: 500 } : undefined} onClick={() => p.onReconnect(c)}>
                      {reauth ? "Re-authenticate" : p.labels.reconnect}
                    </button>
                    {confirming === c.id ? (
                      <button type="button" className={action} style={{ color: "#eea079" }} onClick={() => { setConfirming(null); p.onRevoke(c) }}>
                        Tap again to {p.labels.revoke.toLowerCase()}
                      </button>
                    ) : (
                      <button type="button" className={action} onClick={() => setConfirming(c.id)}>{p.labels.revoke}</button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}

        <Label>{p.labels.available}</Label>
        {p.loadingApps ? (
          <p className="m-0 px-1 text-sm text-[#9aabb1]">{p.labels.loading}</p>
        ) : (
          <div className={`${card} px-4`}>
            {p.apps.map((app) => (
              <div key={app.id} className="flex items-center gap-3 border-b py-3 last:border-b-0" style={{ borderColor: quiet }}>
                <AppIcon app={app} fallback={app.icon} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[15px] text-[#f3f5f5]">{app.name}</div>
                  <div className="line-clamp-2 text-xs leading-snug text-[#9aabb1]">{app.description}</div>
                </div>
                {app.authType === "oauth" ? (
                  p.renderOAuth(app, action)
                ) : (
                  <button type="button" className={action} onClick={() => p.onConnectManual(app)}>
                    {p.connectedAppIds.has(app.id) ? p.labels.addAnother : p.labels.connect}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  )
}
