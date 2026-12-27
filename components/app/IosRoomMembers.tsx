"use client"

/**
 * Who is in a room, for the iOS app: a bottom sheet listing the owner, people and agents, and, for
 * someone who may manage the room, adding a person by email and removing one. Uses the web room's
 * endpoints: GET /api/workspace/[id]/members, POST /api/workspace/[id]/acl (email + role) and
 * DELETE /api/workspace/[id]/acl/[userId]. Inviting only works for people who already have an
 * Aivory account (the endpoint answers 404 otherwise); there is no email invitation for strangers.
 */
import { useState } from "react"
import { createPortal } from "react-dom"
import { AgentAvatar } from "@/components/office/AgentAvatar"
import { Initials } from "@/components/app/iosUi"
import ErrorNote from "@/components/shared/ErrorNote"
import { collabAuthHeaders } from "@/lib/collabClient"
import { agentDisplayName } from "@/lib/spaceAgent"

export type RoomPerson = { id: string; email: string | null; name: string | null; role?: string }
export type RoomMembers = {
  canManage?: boolean
  owner: RoomPerson | null
  users: RoomPerson[]
  team: RoomPerson[]
  agents: { type: string; role?: string }[]
}

const ROLES = ["viewer", "editor", "admin"] as const
const label = (p: RoomPerson) => p.name || p.email || p.id
const status = (r: Response) => (r.status === 404 ? "No Aivory account uses that email." : r.status === 403 ? "You can’t manage this room." : r.status === 400 ? "That person already has access." : "Couldn’t do that. Try again.")

export default function IosRoomMembers({ roomId, roomTitle, members, failed, onRetry, onClose, onChanged }: { roomId: string; roomTitle: string; members: RoomMembers | null; failed: boolean; onRetry: () => void; onClose: () => void; onChanged: () => void }) {
  const [email, setEmail] = useState("")
  const [role, setRole] = useState<(typeof ROLES)[number]>("editor")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const manage = !!members?.canManage

  const invite = async () => {
    const e = email.trim()
    if (!e || busy) return
    setBusy(true)
    setError(null)
    try {
      const r = await fetch(`/api/workspace/${roomId}/acl`, { method: "POST", headers: { "Content-Type": "application/json", ...collabAuthHeaders() }, body: JSON.stringify({ email: e, role }) })
      if (!r.ok) setError(status(r))
      else {
        setEmail("")
        onChanged()
      }
    } catch {
      setError("Couldn’t reach the server. Try again.")
    } finally {
      setBusy(false)
    }
  }

  const remove = async (p: RoomPerson) => {
    setError(null)
    try {
      const r = await fetch(`/api/workspace/${roomId}/acl/${encodeURIComponent(p.id)}`, { method: "DELETE", headers: collabAuthHeaders() })
      if (!r.ok) setError(status(r))
      else onChanged()
    } catch {
      setError("Couldn’t reach the server. Try again.")
    }
  }

  const row = (p: RoomPerson, note: string, removable = false) => (
    <li key={`${note}-${p.id}`} className="flex items-center gap-3 py-2">
      <Initials name={label(p)} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-[15px] font-bold text-[#f3f5f5]">{label(p)}</div>
        <div className="truncate text-[13px] text-[#9aabb1]">{p.name && p.email ? `${p.email} · ${note}` : note}</div>
      </div>
      {removable && manage && (
        <button type="button" onClick={() => void remove(p)} aria-label={`Remove ${label(p)}`} className="h-11 shrink-0 rounded-full px-4 text-[13px] font-bold text-[#9aabb1] active:opacity-60">
          Remove
        </button>
      )}
    </li>
  )

  // On <body>: the Workspace screen is its own layer below the dock, so a sheet inside it was covered by the dock.
  return createPortal(
    <div className="ios-sheet" data-open data-no-swipe data-ios-bottom-sheet role="dialog" aria-modal="true" aria-label={`${roomTitle} members`}>
      <button type="button" className="ios-sheet__scrim" aria-label="Close" onClick={onClose} />
      <div className="ios-sheet__body">
        <div className="flex items-center justify-between px-4 pb-2 pt-4">
          <h2 className="text-[17px] font-bold text-[#f3f5f5]">Members</h2>
          <button type="button" onClick={onClose} className="h-11 rounded-full px-3 text-[15px] font-bold text-[#f3f5f5]">
            Done
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto px-4 pb-4">
          {!members && failed ? (
            <div className="flex flex-col items-center gap-3 py-6">
              <p className="text-[15px] text-[#9aabb1]">Couldn’t load the members.</p>
              <button type="button" onClick={onRetry} className="h-11 rounded-full bg-[rgb(214_234_240/0.08)] px-6 text-[15px] font-medium text-[#f3f5f5]">
                Try again
              </button>
            </div>
          ) : !members ? (
            <p className="py-6 text-center text-[15px] text-[#9aabb1]">Loading…</p>
          ) : (
            <ul>
              {members.owner && row(members.owner, "Owner")}
              {members.users.map((p) => row(p, p.role ?? "viewer", true))}
              {members.team.filter((p) => p.id !== members.owner?.id && !members.users.some((u) => u.id === p.id)).map((p) => row(p, `Team ${p.role ?? "member"}`))}
              {members.agents.map((a) => (
                <li key={a.type} className="flex items-center gap-3 py-2">
                  <AgentAvatar type={a.type} size={36} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[15px] font-bold text-[#f3f5f5]">{agentDisplayName(a.type)}</div>
                    <div className="text-[13px] text-[#9aabb1]">Agent</div>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {manage && (
            <form
              className="mt-3 flex flex-col gap-2 border-t border-[rgb(214_234_240/0.09)] pt-4"
              onSubmit={(e) => {
                e.preventDefault()
                void invite()
              }}
            >
              <label htmlFor="ios-room-invite" className="text-[13px] font-bold text-[#9aabb1]">
                Invite by email
              </label>
              <input
                id="ios-room-invite"
                type="email"
                inputMode="email"
                autoCapitalize="none"
                autoCorrect="off"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@company.com"
                className="h-11 rounded-full border border-[rgb(214_234_240/0.09)] bg-[#141b1e] px-5 text-[16px] text-[#f3f5f5] outline-none placeholder:text-[#9aabb1]"
              />
              <div className="ios-glass-seg flex rounded-full" role="group" aria-label="Role">
                {ROLES.map((r) => (
                  <button key={r} type="button" aria-pressed={role === r} onClick={() => setRole(r)} className="h-10 flex-1 rounded-full text-[14px] capitalize">
                    {r}
                  </button>
                ))}
              </div>
              <button type="submit" disabled={!email.trim() || busy} className="h-11 rounded-full bg-[rgb(214_234_240/0.08)] text-[15px] font-semibold text-[#f3f5f5] disabled:opacity-40 active:scale-[0.99]">
                {busy ? "Inviting…" : "Invite"}
              </button>
            </form>
          )}
          {error && <ErrorNote className="mt-3">{error}</ErrorNote>}
        </div>
      </div>
    </div>,
    document.body,
  )
}
