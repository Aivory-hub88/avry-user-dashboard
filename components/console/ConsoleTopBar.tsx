import { Bot, Plus, Terminal } from "lucide-react"
import { useMode } from "@/contexts/ModeContext"
import { PREBUILT_AGENTS } from "@/lib/agentChat"
import type { AgentTeam } from "@/lib/agentTeams"

/** direct = regular Aivory Console chat, agents = a chat with one agent,
 *  room = the multi-agent group. */
export type ConsoleChatMode = "direct" | "agents" | "room"

const MODES: { key: ConsoleChatMode; title: string }[] = [
  { key: "direct", title: "Regular chat with Aivory Console" },
  { key: "agents", title: "Chat with one agent" },
  { key: "room", title: "Group chat — @mention deployed agents" },
]

interface ConsoleTopBarProps {
  onNewChat: () => void
  /** Room toggle — hidden unless the caller wires room mode (console page). */
  chatMode?: ConsoleChatMode
  onChatModeChange?: (mode: ConsoleChatMode) => void
  /** Deployed-agent count shown on the Room pill. */
  roomCount?: number
  /** Agent Teams (ADR-020): scope the Room to one team's agents. Hidden with no teams. */
  teams?: AgentTeam[]
  teamId?: string | null
  onTeamChange?: (id: string | null) => void
  /** Open the "New group" flow (WhatsApp-style: pick agents, name it). */
  onNewGroup?: () => void
  /** Open "Group info" for the selected group. */
  onEditGroup?: () => void
}

/**
 * Room groups, no dropdown: one button to create a group, and your existing
 * groups as chips (click to use one, click again to go back to all agents).
 */
function GroupBar({
  teams,
  teamId,
  onTeamChange,
  onNewGroup,
  onEditGroup,
}: {
  teams: AgentTeam[]
  teamId: string | null
  onTeamChange: (id: string | null) => void
  onNewGroup: () => void
  onEditGroup?: () => void
}) {
  return (
    <div className="ml-1 flex min-w-0 items-center gap-1.5">
      <button
        type="button"
        onClick={onNewGroup}
        aria-label="Create group"
        title="Create group"
        className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-dashed border-white/25 bg-white/[0.045] px-2.5 py-1 text-[11px] font-medium text-white/75 backdrop-blur-xl backdrop-saturate-150 shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_2px_10px_rgba(0,0,0,0.22)] transition-all duration-200 hover:border-solid hover:border-white/35 hover:bg-white/[0.11] hover:text-white active:scale-[0.97]"
      >
        <Plus size={12} strokeWidth={2.5} />
        <span className="hidden xl:inline">Create group</span>
      </button>
      {teams.map((t) => {
        const on = t.id === teamId
        return (
          <span
            key={t.id}
            className={`flex min-w-0 items-center rounded-full p-[3px] transition-all duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] ${
              on
                ? "border border-white/15 bg-white/[0.055] backdrop-blur-xl backdrop-saturate-150 shadow-[inset_0_1px_0_rgba(255,255,255,0.12),inset_0_-1px_0_rgba(0,0,0,0.25),0_4px_14px_rgba(0,0,0,0.28)]"
                : "gap-0.5"
            }`}
          >
            <button
              type="button"
              aria-pressed={on}
              onClick={() => onTeamChange(on ? null : t.id)}
              title={on ? "Back to all agents" : `Use ${t.name} in this room`}
              className={`flex min-w-0 max-w-[11rem] items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-medium transition-all duration-200 active:scale-[0.97] ${
                on
                  ? "border-white/30 bg-[linear-gradient(180deg,rgba(255,255,255,0.24)_0%,rgba(255,255,255,0.10)_58%,rgba(255,255,255,0.16)_100%)] text-white backdrop-blur-md shadow-[inset_0_1px_1px_rgba(255,255,255,0.45),inset_0_-1px_2px_rgba(0,0,0,0.22),0_2px_10px_rgba(0,0,0,0.3)]"
                  : "border-white/12 bg-white/[0.045] text-white/65 backdrop-blur-xl backdrop-saturate-150 shadow-[inset_0_1px_0_rgba(255,255,255,0.10),0_2px_8px_rgba(0,0,0,0.2)] hover:border-white/25 hover:bg-white/[0.10] hover:text-white/95"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 shrink-0 rounded-full transition-colors ${
                  on
                    ? "bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.7)]"
                    : "bg-white/30"
                }`}
              />
              <span className="truncate">{t.name}</span>
            </button>
            {on && onEditGroup && (
              <button
                type="button"
                onClick={onEditGroup}
                aria-label="Group info"
                className="shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium text-white/60 transition-colors duration-150 hover:bg-white/[0.08] hover:text-white active:scale-[0.97]"
              >
                Info
              </button>
            )}
          </span>
        )
      })}
    </div>
  )
}

export default function ConsoleTopBar({ onNewChat, chatMode, onChatModeChange, roomCount = 0, teams = [], teamId = null, onTeamChange, onNewGroup, onEditGroup }: ConsoleTopBarProps) {
  const { agentTarget } = useMode()
  const activeAgent = PREBUILT_AGENTS.find((a) => a.type === agentTarget)
  const inRoom = chatMode === "room"

  return (
    <div data-console-topbar className="flex h-12 shrink-0 items-center justify-between border-b border-transparent bg-surface-1/70 px-6 sticky top-0 z-10 backdrop-blur-xl">
      <div className="flex min-w-0 flex-1 items-center gap-2 text-[13px] font-medium text-white/80">
        {inRoom ? (
          <span className="hidden shrink-0 whitespace-nowrap text-[13px] font-medium text-white/80 2xl:inline">Mission Control Room</span>
        ) : (
          <span data-console-title className="contents">
            {activeAgent ? <Bot className="w-3.5 h-3.5 text-white/60" /> : <Terminal className="w-3.5 h-3.5 text-white/60" />}
            <span className="whitespace-nowrap">{activeAgent ? activeAgent.name : "Aivory Console"}</span>
          </span>
        )}
        {agentTarget && !inRoom && (
          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white/[0.06] text-white/70 border border-white/10 uppercase tracking-wider">
            Agent
          </span>
        )}
        {onChatModeChange && (
          <span
            className="relative ml-2 grid shrink-0 grid-cols-3 items-center rounded-full border border-white/15 bg-white/[0.055] p-[3px] backdrop-blur-xl backdrop-saturate-150 shadow-[inset_0_1px_0_rgba(255,255,255,0.12),inset_0_-1px_0_rgba(0,0,0,0.28),0_4px_16px_rgba(0,0,0,0.28)]"
            role="tablist"
            aria-label="Chat mode"
          >
            <span
              aria-hidden
              className="pointer-events-none absolute inset-y-[3px] left-[3px] w-[calc((100%-6px)/3)] rounded-full border border-white/30 bg-[linear-gradient(180deg,rgba(255,255,255,0.24)_0%,rgba(255,255,255,0.10)_58%,rgba(255,255,255,0.16)_100%)] backdrop-blur-md shadow-[inset_0_1px_1px_rgba(255,255,255,0.48),inset_0_-1px_2px_rgba(0,0,0,0.22),0_2px_10px_rgba(0,0,0,0.34)] transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none"
              style={{ transform: `translateX(${Math.max(0, MODES.findIndex((m) => m.key === chatMode)) * 100}%)` }}
            />
            {MODES.map((m) => (
              <button
                key={m.key}
                role="tab"
                aria-selected={chatMode === m.key}
                onClick={() => onChatModeChange(m.key)}
                title={m.title}
                className={`relative z-10 whitespace-nowrap rounded-full px-3.5 py-1 text-center text-[11px] font-semibold transition-all duration-200 active:scale-[0.97] ${
                  chatMode === m.key
                    ? "text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.25)]"
                    : "text-white/55 hover:text-white/85"
                }`}
              >
                {m.key === "direct" ? "Direct" : m.key === "agents" ? "Agents" : `Group${roomCount > 0 ? ` · ${roomCount}` : ""}`}
              </button>
            ))}
          </span>
        )}
        {inRoom && onTeamChange && onNewGroup && (
          <GroupBar teams={teams} teamId={teamId} onTeamChange={onTeamChange} onNewGroup={onNewGroup} onEditGroup={onEditGroup} />
        )}
      </div>
      <div className="ml-3 flex shrink-0 items-center">
        <button
          type="button"
          onClick={onNewChat}
          title="Start a new conversation"
          aria-label="New chat"
          className="flex items-center gap-1.5 rounded-[9px] px-2.5 py-1.5 text-[12.5px] font-medium text-white/75 transition-[background-color,color,transform] duration-150 ease-out hover:bg-white/[0.08] hover:text-white active:scale-[0.97]"
        >
          <Plus size={15} strokeWidth={2} />
          New
        </button>
      </div>
    </div>
  )
}
