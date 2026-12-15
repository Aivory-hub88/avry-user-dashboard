"use client"

/**
 * Inbox: what the agents are waiting on you for. Built for the iOS app (the dock's second tab),
 * reading the same approvals as Console's rail through `useAgentApprovals`; on desktop the rail
 * stays the place for this.
 */
import { useState } from "react"
import { AgentAvatar } from "@/components/office/AgentAvatar"
import { useAgentApprovals } from "@/hooks/useAgentApprovals"
import { describeTool, readVerifierFinding, type PendingApproval } from "@/lib/agentApprovals"
import { PREBUILT_AGENTS } from "@/lib/agentChat"

function ago(iso: string): string {
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000))
  if (!Number.isFinite(min)) return ""
  if (min < 1) return "now"
  if (min < 60) return `${min} min ago`
  const h = Math.round(min / 60)
  if (h < 24) return `${h} h ago`
  return `${Math.round(h / 24)} d ago`
}

/** The few plain values worth showing before someone approves: who, what, to where. */
function details(a: PendingApproval): [string, string][] {
  return Object.entries(a.arguments ?? {})
    .filter(([, v]) => typeof v === "string" || typeof v === "number")
    .slice(0, 5)
    .map(([k, v]) => [k.replace(/_/g, " "), String(v)])
}

function Row({
  approval,
  agentName,
  open,
  onToggle,
  onDecide,
  busy,
  error,
}: {
  approval: PendingApproval
  agentName: string
  open: boolean
  onToggle: () => void
  onDecide: (d: "approve" | "deny") => void
  busy: "approve" | "deny" | null
  error: string | null
}) {
  const finding = readVerifierFinding(approval)
  const note =
    finding?.verdict === "flag"
      ? `Flagged by the automated check: ${finding.reasoning}`
      : finding?.verdict === "ok" && finding.reasoning
        ? `Automated check: ${finding.reasoning}`
        : approval.unattended
          ? "Raised by a scheduled run. Nothing is blocked while this waits."
          : null
  const rows = details(approval)

  return (
    <li className="border-t border-white/[0.09] first:border-t-0">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center gap-3 px-4 py-3.5 text-left active:bg-white/[0.04]"
      >
        <AgentAvatar type={approval._agent_type} size={36} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-medium text-white/95">{describeTool(approval.tool_name)}</span>
          <span className="block truncate text-[12.5px] text-white/50">
            {agentName} · {ago(approval.requested_at)}
          </span>
        </span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
          className={`shrink-0 text-white/35 transition-transform duration-200 ${open ? "rotate-90" : ""}`}>
          <path d="m9 18 6-6-6-6" />
        </svg>
      </button>

      {open && (
        <div className="px-4 pb-4">
          {rows.length > 0 && (
            <dl className="mb-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13.5px]">
              {rows.map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="capitalize text-white/50">{k}</dt>
                  <dd className="min-w-0 break-words text-white/90">{v.length > 160 ? `${v.slice(0, 160)}…` : v}</dd>
                </div>
              ))}
            </dl>
          )}
          {note && <p className="mb-3 text-[13px] leading-snug text-white/60">{note}</p>}
          {error && (
            <p role="alert" className="mb-3 text-[13px] leading-snug text-white/80">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => onDecide("deny")}
              className="h-12 flex-none rounded-2xl bg-white/[0.08] px-5 text-[15px] font-medium text-white/85 active:scale-[0.97] disabled:opacity-50"
            >
              {busy === "deny" ? "Denying…" : "Deny"}
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => onDecide("approve")}
              className="h-12 flex-1 rounded-2xl bg-white text-[15px] font-semibold text-[#141a1d] active:scale-[0.97] disabled:opacity-50"
            >
              {busy === "approve" ? "Approving…" : "Approve"}
            </button>
          </div>
        </div>
      )}
    </li>
  )
}

/** Like iOS's "content unavailable" screen: a symbol, a title, one line, one action, centred in the space left. */
function Unavailable({ title, text, action }: { title: string; text: string; action?: { label: string; run: () => void } }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-8 pb-24 text-center">
      <svg width="46" height="46" viewBox="0 0 24 24" aria-hidden="true" className="mb-4 text-white/30">
        <rect fill="currentColor" fillOpacity=".45" x="5.500" y="3" width="13" height="11" rx="3.500" />
        <path fill="currentColor" d="M2 13.500A1.500 1.500 0 013.500 12H8a1 1 0 011 1 3 3 0 006 0 1 1 0 011-1h4.500a1.500 1.500 0 011.500 1.500V17a4 4 0 01-4 4H6a4 4 0 01-4-4z" />
      </svg>
      <p className="text-[20px] font-semibold tracking-tight text-white/90">{title}</p>
      <p className="mt-1.5 max-w-[280px] text-[15px] leading-snug text-white/50">{text}</p>
      {action && (
        <button
          type="button"
          onClick={action.run}
          className="mt-5 h-11 rounded-full bg-white/[0.1] px-6 text-[15px] font-medium text-white active:scale-[0.97]"
        >
          {action.label}
        </button>
      )}
    </div>
  )
}

export default function InboxPage() {
  const { byAgent, total, error, loaded, refetch, resolve } = useAgentApprovals()
  const [openId, setOpenId] = useState<string | null>(null)
  const [busy, setBusy] = useState<{ id: string; decision: "approve" | "deny" } | null>(null)
  const [failed, setFailed] = useState<{ id: string; message: string } | null>(null)

  const all = Object.values(byAgent)
    .flat()
    .sort((a, b) => new Date(b.requested_at).getTime() - new Date(a.requested_at).getTime())
  // The newest decision is open on arrival, as the design has it.
  const current = openId ?? all[0]?.id ?? null
  const nameOf = (type?: string) => PREBUILT_AGENTS.find((p) => p.type === type)?.name ?? "Agent"

  const decide = async (a: PendingApproval, decision: "approve" | "deny") => {
    setBusy({ id: a.id, decision })
    setFailed(null)
    try {
      await resolve(a, decision)
      setOpenId(null)
    } catch {
      setFailed({ id: a.id, message: "That didn't go through, so nothing was sent. Check your connection and try again." })
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-[640px] flex-1 flex-col px-4 pb-6 pt-4">
      <h1 className="mb-4 px-1 text-[28px] font-light tracking-tight text-white">Inbox</h1>

      {!loaded ? null : error ? (
        <Unavailable
          title="Can’t load your Inbox"
          text="Nothing was approved or denied. Check your connection and try again."
          action={{ label: "Try again", run: refetch }}
        />
      ) : total === 0 ? (
        <Unavailable title="Nothing waiting" text="When an agent needs a decision from you, it shows up here." />
      ) : (
        <ul className="overflow-hidden rounded-[22px] bg-white/[0.055] shadow-[inset_0_0.5px_0_rgb(255_255_255/0.22),inset_0_0_0_0.5px_rgb(255_255_255/0.08)]">
          {all.map((a) => (
            <Row
              key={a.id}
              approval={a}
              agentName={nameOf(a._agent_type)}
              open={current === a.id}
              onToggle={() => setOpenId(current === a.id ? "" : a.id)}
              onDecide={(d) => decide(a, d)}
              busy={busy?.id === a.id ? busy.decision : null}
              error={failed?.id === a.id ? failed.message : null}
            />
          ))}
        </ul>
      )}
    </div>
  )
}
