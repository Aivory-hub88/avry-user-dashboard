"use client"

/**
 * Header of Console in the iOS app (see desktop/aivory-ios-design, Main): the menu button that opens
 * the conversation history panel, the app tile and title on the left, new conversation and the
 * account on the right. It replaces the web's hamburger bar and the Direct / Agents / Group switch,
 * which the phone layout does not use.
 */
import { useRouter } from "next/navigation"
import { useSyncExternalStore } from "react"
import { AgentAvatar } from "@/components/office/AgentAvatar"
import { useSay } from "@/hooks/useSay"
import { AuthManager } from "@/lib/authManager"

const noSubscribe = () => () => {}

function initials(): string {
  const u = AuthManager.getUser() as { name?: string; email?: string } | null
  const src = (u?.name || u?.email || "").trim()
  if (!src) return ""
  const parts = src.split(/[\s@._-]+/).filter(Boolean)
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase()
}

export default function IosConsoleHeader({
  onNew,
  onHistory,
  onPickAgent,
  onPanel,
  agentType,
  agentName,
  inRoom = false,
}: {
  onNew: () => void
  onHistory: () => void
  /** Opens the agent switcher. The title is the button: it names who you are talking to. */
  onPickAgent: () => void
  /** Opens the side panel (approvals, running work, tasks) for the open conversation. */
  onPanel?: () => void
  /** The agent the open conversation is with; null for the regular Console chat. */
  agentType: string | null
  agentName: string
  inRoom?: boolean
}) {
  const say = useSay()
  const router = useRouter()
  const who = useSyncExternalStore(noSubscribe, initials, () => "")

  return (
    <header className="ios-header">
      <div className="ios-header__title">
        <button type="button" onClick={onHistory} aria-label={say("Open conversation history", "Buka riwayat percakapan")} className="ios-header__btn">
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
            <path fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" d="M4 7h16M4 12h16M4 17h10" />
          </svg>
        </button>
        <button
          type="button"
          onClick={onPickAgent}
          aria-label={say(`Talking to ${agentName}. Switch agent`, `Berbicara dengan ${agentName}. Ganti agen`)}
          aria-haspopup="dialog"
          className="ios-header__who"
        >
          {agentType ? (
            <AgentAvatar type={agentType} size={28} />
          ) : (
            <span className="ios-header__tile" aria-hidden="true">
              <svg width="19" height="19" viewBox="0 0 24 24">
                <path fill="currentColor" fillOpacity=".45" d="M10 3h8a4 4 0 014 4v5a4 4 0 01-4 4v2.500L14.500 16H10a4 4 0 01-4-4V7a4 4 0 014-4z" />
                <path fill="currentColor" d="M6 8h7a4 4 0 014 4v3a4 4 0 01-4 4H9.500L5 22v-3.300A4 4 0 012 15v-3a4 4 0 014-4z" />
              </svg>
            </span>
          )}
          <h1>{agentType || inRoom ? agentName : "Console"}</h1>
          <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" className="ios-header__chev">
            <path fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" d="M6 9l6 6 6-6" />
          </svg>
        </button>
      </div>
      <div className="ios-header__actions">
        {onPanel && (
          <button type="button" onClick={onPanel} aria-label={say("Open side panel", "Buka panel samping")} aria-haspopup="dialog" className="ios-header__btn">
            <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
              <rect x="3.500" y="4.500" width="17" height="15" rx="3.500" fill="none" stroke="currentColor" strokeWidth="2.200" />
              <path fill="none" stroke="currentColor" strokeWidth="2.200" strokeLinecap="round" d="M15 5v14" />
            </svg>
          </button>
        )}
        <button type="button" onClick={onNew} aria-label={say("New conversation", "Percakapan baru")} className="ios-header__btn">
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
            <path fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" d="M12 5.500v13M5.500 12h13" />
          </svg>
        </button>
        <button type="button" onClick={() => router.push("/settings")} aria-label={say("Settings and account", "Pengaturan dan akun")} className="ios-header__btn ios-header__btn--account">
          {who || (
            <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
              <circle fill="currentColor" cx="12" cy="8" r="4" />
              <path fill="currentColor" fillOpacity=".6" d="M4 20c0-4 3.500-6 8-6s8 2 8 6z" />
            </svg>
          )}
        </button>
      </div>
    </header>
  )
}
