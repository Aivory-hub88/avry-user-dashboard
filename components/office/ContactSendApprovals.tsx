"use client"
/**
 * Cards for messages an agent wants to send to one of the owner's WhatsApp contacts. One card per pending
 * message: the contact's name (never the number), the exact text, the cost estimate, and Approve / Reject /
 * Edit. After a decision the card shows what really happened — "sent" only when it was sent.
 */
import { useCallback, useEffect, useState } from "react"
import { IoChatbubbleEllipses } from "react-icons/io5"
import { APPROVALS_CHANGED_EVENT } from "@/lib/agentApprovals"
import {
  decideContactApproval,
  editContactApproval,
  formatRupiah,
  listContactApprovals,
  type ContactApproval,
  type ContactDecisionOutcome,
} from "@/lib/contactApprovals"
import { NotificationCard } from "@/components/office/NotificationCard"

const POLL_MS = 30_000

export function ContactSendApprovals({ agentType }: { agentType: string | null }) {
  const [items, setItems] = useState<ContactApproval[]>([])
  const [outcomes, setOutcomes] = useState<Record<string, ContactDecisionOutcome>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null)
  const [error, setError] = useState<{ id: string; message: string } | null>(null)

  const refetch = useCallback(() => {
    listContactApprovals().then(setItems).catch(() => {})
  }, [])

  useEffect(() => {
    refetch()
    const t = setInterval(refetch, POLL_MS)
    window.addEventListener(APPROVALS_CHANGED_EVENT, refetch)
    return () => {
      clearInterval(t)
      window.removeEventListener(APPROVALS_CHANGED_EVENT, refetch)
    }
  }, [refetch])

  const decide = async (a: ContactApproval, decision: "approve" | "reject") => {
    if (busy) return
    setBusy(a.approval_id)
    setError(null)
    try {
      const out = await decideContactApproval(a.approval_id, decision)
      setOutcomes((o) => ({ ...o, [a.approval_id]: out }))
      refetch()
    } catch {
      setError({ id: a.approval_id, message: "Couldn't send your decision — try again." })
    } finally {
      setBusy(null)
    }
  }

  const saveEdit = async () => {
    if (!editing || busy) return
    setBusy(editing.id)
    setError(null)
    try {
      const updated = await editContactApproval(editing.id, editing.text)
      setItems((all) => all.map((x) => (x.approval_id === updated.approval_id ? updated : x)))
      setEditing(null)
    } catch {
      setError({ id: editing.id, message: "Couldn't save the new text — it may have expired." })
    } finally {
      setBusy(null)
    }
  }

  // This agent's cards: pending ones, and the ones just decided here (so the true result stays visible).
  const mine = items.filter(
    (a) => (agentType === null || a.agent_type === agentType) && (a.status === "pending" || outcomes[a.approval_id]),
  )
  if (mine.length === 0) return null

  return (
    <section className="mb-[14px] flex flex-col gap-[8px]" aria-label="Messages waiting for your approval">
      <div className="flex items-baseline gap-[7px] px-0.5">
        <span className="text-[12px] font-semibold leading-none text-white/65">Messages to contacts</span>
        <span className="text-[11px] text-amber">{mine.filter((a) => a.status === "pending" && !outcomes[a.approval_id]).length}</span>
      </div>
      {mine.map((a) => {
        const out = outcomes[a.approval_id]
        const name = a.contact_name || "this contact"
        const body = a.text ?? (a.template ? `${a.template.name}: ${a.template.params.join(" | ")}` : "")
        if (out) {
          return (
            <NotificationCard
              key={a.approval_id}
              tone={out.status === "sent" ? "info" : out.status === "cancelled" ? "info" : "error"}
              icon={<IoChatbubbleEllipses className="h-[15px] w-[15px]" />}
              title={`To ${name}`}
              subtitle={<span role="status">{out.reply ?? out.status}</span>}
            />
          )
        }
        const isEditing = editing?.id === a.approval_id
        return (
          <NotificationCard
            key={a.approval_id}
            tone="warn"
            badge="Needs approval"
            icon={<IoChatbubbleEllipses className="h-[15px] w-[15px]" />}
            title={`Message to ${name}`}
            subtitle={
              isEditing ? (
                <textarea
                  aria-label={`Message to ${name}`}
                  value={editing.text}
                  onChange={(e) => setEditing({ id: a.approval_id, text: e.target.value })}
                  rows={4}
                  className="w-full resize-y rounded-lg border border-white/10 bg-black/20 p-2 text-[12.5px] text-white"
                />
              ) : (
                <span className="line-clamp-none whitespace-pre-wrap break-words">{body}</span>
              )
            }
            actions={
              <div className="flex w-full flex-col gap-2">
                {a.estimate && (
                  <span className="text-[11.5px] text-white/60">
                    Estimated cost {formatRupiah(a.estimate.amount)} per delivered message
                  </span>
                )}
                {error?.id === a.approval_id && (
                  <span className="text-[12px] text-[#FF6961]" role="alert">{error.message}</span>
                )}
                <div className="flex gap-2">
                  {isEditing ? (
                    <>
                      <button type="button" disabled={!!busy || !editing.text.trim()} onClick={saveEdit} className="h-8 flex-1 rounded-lg bg-white/10 text-[12.5px] font-semibold text-white disabled:opacity-50">Save text</button>
                      <button type="button" disabled={!!busy} onClick={() => setEditing(null)} className="h-8 flex-1 rounded-lg bg-white/[0.06] text-[12.5px] text-white disabled:opacity-50">Cancel</button>
                    </>
                  ) : (
                    <>
                      <button type="button" disabled={!!busy} onClick={() => decide(a, "reject")} className="h-8 flex-1 rounded-lg bg-white/[0.06] text-[12.5px] text-white disabled:opacity-50">Reject</button>
                      {a.text && (
                        <button type="button" disabled={!!busy} onClick={() => setEditing({ id: a.approval_id, text: a.text ?? "" })} className="h-8 flex-1 rounded-lg bg-white/[0.06] text-[12.5px] text-white disabled:opacity-50">Edit</button>
                      )}
                      <button type="button" disabled={!!busy} onClick={() => decide(a, "approve")} className="h-8 flex-1 rounded-lg bg-white/10 text-[12.5px] font-semibold text-white disabled:opacity-50">Approve &amp; send</button>
                    </>
                  )}
                </div>
              </div>
            }
          />
        )
      })}
    </section>
  )
}
