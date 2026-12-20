'use client'

/**
 * Approve / Deny card under an agent's chat bubble, like a permission prompt
 * in a coding agent: what the agent wants to do, then two buttons. It sits
 * next to — not instead of — the conversational path (replying "Ya") and the
 * rail card; all three resolve the same pending approval. Presentational:
 * the decision itself is made by `useChat().decideApproval`.
 */

import { useEffect, useState } from 'react'
import { listPendingApprovals, summarizeApproval } from '@/lib/agentApprovals'

export interface ApprovalCardProps {
  /** The approval's id: used to look up its arguments (recipient, subject…) for the card. */
  id?: string
  toolName: string
  riskTier: string
  outcome?: 'approved' | 'denied' | null
  busy?: boolean
  error?: string | null
  onApprove: () => void
  onDeny: () => void
}

export default function ApprovalCard({ id, toolName, riskTier, outcome, busy, error, onApprove, onDeny }: ApprovalCardProps) {
  const [args, setArgs] = useState<Record<string, unknown> | null>(null)
  useEffect(() => {
    if (!id || outcome) return
    let cancelled = false
    listPendingApprovals()
      .then((all) => {
        if (!cancelled) setArgs(all.find((a) => a.id === id)?.arguments ?? null)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [id, outcome])
  const { title: what, rows } = summarizeApproval(toolName, args)

  if (outcome) {
    return (
      <div className="mt-3 text-sm text-[#9aabb1]" role="status">
        {outcome === 'approved' ? 'Approved' : 'Denied'} · {what}
      </div>
    )
  }

  // Flat, one tone: the question, one quiet line when it cannot be undone, then two equal buttons.
  return (
    <div
      className="ios-glass mt-3 rounded-2xl border border-[rgb(214_234_240/0.14)] bg-[rgb(24_32_36/0.58)] p-4 backdrop-blur-xl shadow-[inset_0_1px_0_rgb(255_255_255/0.2),0_12px_32px_-12px_rgb(0_0_0/0.45)]"
      role="group"
      aria-label={`Approval needed: ${what}`}
    >
      <p className="m-0 text-[15px] leading-snug text-[#f3f5f5]">{what}</p>
      {rows.length > 0 && (
        <dl className="m-0 mt-2.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px]">
          {rows.map((r) => (
            <div key={r.label} className="contents">
              <dt className="text-[#9aabb1]">{r.label}</dt>
              <dd className="m-0 min-w-0 break-words text-[#f3f5f5] [&]:line-clamp-4">{r.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {riskTier === 'irreversible' && (
        <p className="m-0 mt-1 text-[13px] text-[#9aabb1]">This action can&apos;t be undone once it runs.</p>
      )}
      {error && (
        <p className="m-0 mt-2 text-[13px] text-[#eea079]" role="alert">{error}</p>
      )}
      <div className="mt-3.5 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={onDeny}
          disabled={busy}
          className="h-11 rounded-xl bg-[rgb(214_234_240/0.08)] text-[15px] text-[#f3f5f5] active:opacity-70 disabled:opacity-50"
        >
          Deny
        </button>
        <button
          type="button"
          onClick={onApprove}
          disabled={busy}
          className="h-11 rounded-xl bg-[rgb(214_234_240/0.08)] text-[15px] font-medium text-[#f3f5f5] active:opacity-70 disabled:opacity-50"
        >
          Approve
        </button>
      </div>
    </div>
  )
}
