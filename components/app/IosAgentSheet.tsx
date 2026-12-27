"use client"

/**
 * Who Console is talking to, in the iOS app. Tapping the title in the header opens this flat list:
 * the regular Console chat first, then the agents. Picking one opens that agent's own most recent
 * conversation (or starts one), the same behaviour as the web's agent column, so moving between
 * agents is one tap instead of typing @Name or digging through the history.
 */
import { useSay } from "@/hooks/useSay"
import { AgentAvatar } from "@/components/office/AgentAvatar"

export interface IosAgentOption {
  type: string
  name: string
  title?: string
}

const tick = (
  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" className="text-[#f3f5f5]">
    <path fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" d="M5 12.500l4.500 4.500L19 7.500" />
  </svg>
)

export default function IosAgentSheet({
  open,
  agents,
  current,
  inRoom,
  onRoom,
  onPick,
  onClose,
}: {
  open: boolean
  agents: IosAgentOption[]
  /** The agent type of the open conversation; null for the regular Console chat. */
  current: string | null
  /** The open conversation is the Room, the group chat with every agent. */
  inRoom: boolean
  onRoom: () => void
  onPick: (type: string | null) => void
  onClose: () => void
}) {
  const say = useSay()
  if (!open) return null

  const pick = (type: string | null) => {
    onPick(type)
    onClose()
  }

  const row = "flex min-h-[56px] w-full items-center gap-3 rounded-[14px] px-3 py-2 text-left active:bg-[#141b1e]"

  return (
    <div data-no-swipe className="fixed inset-0 z-[80]" role="dialog" aria-modal="true" aria-label={say("Switch agent", "Ganti agen")}>
      <div className="absolute inset-0 bg-black/55" onClick={onClose} />
      <div
        className="absolute left-3 right-3 max-h-[70vh] overflow-y-auto rounded-[20px] border border-[rgb(214_234_240/0.09)] bg-[#0f1518] p-2"
        style={{ top: "calc(env(safe-area-inset-top, 0px) + 64px)" }}
      >
        <button type="button" onClick={() => pick(null)} aria-current={!inRoom && current === null ? "true" : undefined} className={row}>
          <AgentAvatar type={null} size={36} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] font-medium text-[#f3f5f5]">Console</span>
            <span className="block truncate text-xs text-[#9aabb1]">{say("Regular chat", "Obrolan biasa")}</span>
          </span>
          {!inRoom && current === null && tick}
        </button>
        <button
          type="button"
          onClick={() => {
            onRoom()
            onClose()
          }}
          aria-current={inRoom ? "true" : undefined}
          className={row}
        >
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#1c262a] text-[#f3f5f5]" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24">
              <circle fill="currentColor" cx="9" cy="8" r="3.800" />
              <path fill="currentColor" d="M2.500 18.500c0-3 2.900-5 6.500-5s6.500 2 6.500 5a1.500 1.500 0 01-1.500 1.500H4a1.500 1.500 0 01-1.500-1.500z" />
              <circle fill="currentColor" fillOpacity=".5" cx="17" cy="9" r="3" />
              <path fill="currentColor" fillOpacity=".5" d="M16.500 13.500c3 0 5 1.800 5 4.300a1.200 1.200 0 01-1.200 1.200h-3.100c0-2.200-.9-4.100-2.400-5.200a7 7 0 011.7-.3z" />
            </svg>
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] font-medium text-[#f3f5f5]">Room</span>
            <span className="block truncate text-xs text-[#9aabb1]">{say("Group chat with all agents", "Obrolan grup dengan semua agen")}</span>
          </span>
          {inRoom && tick}
        </button>
        {agents.map((a) => (
          <button key={a.type} type="button" onClick={() => pick(a.type)} aria-current={current === a.type ? "true" : undefined} className={row}>
            <AgentAvatar type={a.type} size={36} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-medium text-[#f3f5f5]">{a.name}</span>
              {a.title && <span className="block truncate text-xs text-[#9aabb1]">{a.title}</span>}
            </span>
            {current === a.type && tick}
          </button>
        ))}
      </div>
    </div>
  )
}
