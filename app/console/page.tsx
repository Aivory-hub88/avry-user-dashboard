"use client"
import { asset } from "@/lib/asset";

import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { useSay } from "@/hooks/useSay"
import type { Say } from "@/lib/say"
import { useState, useRef, useEffect, useCallback, useMemo, cloneElement, type ComponentProps, type KeyboardEvent as ReactKeyboardEvent } from "react"
import dynamic from "next/dynamic"
import Image from "next/image"
import ChatMessage from "@/components/ChatMessage"
import ChatInput, { SendArrowIcon } from "@/components/ChatInput"
import CreditUsageRing from "@/components/credits/CreditUsageRing"
import IosConsoleHeader from "@/components/app/IosConsoleHeader"
import IosAgentSheet from "@/components/app/IosAgentSheet"
import IosHistoryPanel from "@/components/app/IosHistoryPanel"
import { CONSOLE_WISH_EVENT, takeConsoleWish, useIosApp } from "@/components/app/IosDock"
import ConsoleTopBar, { type ConsoleChatMode } from "@/components/console/ConsoleTopBar"
import AgentMentionMenu from "@/components/console/AgentMentionMenu"
import MicButton from "@/components/console/MicButton"
import SuggestionChips from "@/components/chat/SuggestionChips"
import ActionList from "@/components/chat/ActionList"
import { RoutingSuggestBanner } from "@/components/chat/RoutingSuggestBanner"
import { useAgenticStream } from "@/hooks/useAgenticStream"
import { useIntentRouter } from "@/hooks/useIntentRouter"
import { useFileUpload } from "@/hooks/useFileUpload"
import { useAgentMention } from "@/hooks/useAgentMention"
import { useOpenAtBottom } from "@/hooks/useOpenAtBottom"
import { useChat } from "@/hooks/useChat"
import { pickDirectThread } from "@/lib/agentThreads"
import { useNotificationFeed } from "@/hooks/useNotificationFeed"
import { useAgentDeployments } from "@/hooks/useAgentDeployments"
import { useActiveRuns } from "@/hooks/useActiveRuns"
import { useRoomTeam } from "@/hooks/useRoomTeam"
import { filterCandidatesByTeam } from "@/lib/agentTeams"
import RoomGroupModal from "@/components/console/RoomGroupModal"
import TodayTasksCard from "@/components/workspace/TodayTasksCard"
import { useStuckTasks } from "@/hooks/useStuckTasks"
import { PREBUILT_AGENTS } from "@/lib/agentChat"
import { getMentionCandidates, mentionIsComplete, parseAgentMentions, resolveNamedAgents, detectRoundIntent, expandToRoom, inferRoomFallback, isConsoleMention, saveRoomSticky, loadRoomSticky, type MentionCandidate } from "@/lib/agentMentions"
import { fetchLedgerHint } from "@/lib/roomLedger"
import { listConnections, APP_CATALOG } from "@/lib/integrations/store"
import { collabAuthHeaders } from "@/lib/collabClient"
import type { Attachment } from "@/components/UploadMenu"
import { AttachmentCard } from "@/components/AttachmentCard"
import { getUser } from "@/lib/auth"
import { useSettingsModal } from "@/contexts/SettingsModalContext"
import { useMode } from "@/contexts/ModeContext"
import OfficeShell from "@/components/office/OfficeShell"
import AgentColumn from "@/components/office/AgentColumn"
import AgentRail from "@/components/office/AgentRail"
import IosRailPanel from "@/components/app/IosRailPanel"
import { summarizeElsewhere } from "@/lib/elsewhereNotifications"
import AgentDeployNotice from "@/components/office/AgentDeployNotice"
import MissionControl from "@/components/office/MissionControl"
import { AgentAvatar } from "@/components/office/AgentAvatar"
import { useWorkspaceContext } from "@/contexts/WorkspaceContext"
import { useIsFreeAccount } from "@/hooks/usePlanAccess"
import { requestUpgrade } from "@/lib/planAccess"

// LobeHub-style route-split: UploadMenu + WorkflowContainer ditarik dinamis
// agar chunk Console awal tidak ikut membawa pemroses file berat.
const UploadMenu = dynamic(() => import("@/components/UploadMenu"), { ssr: false })

interface Toast { id: string; type: "success" | "error"; message: string }

interface ChipOption {
  textKey: string
  action: "assist" | "redirect"
  tab?: string
}

interface ChipData {
  id: string
  labelKey: string
  options: ChipOption[]
}

const CHIPS: ChipData[] = [
  {
    id: "workspace",
    labelKey: "chipWorkspace",
    options: [{ textKey: "chipOptionWorkspace", action: "assist", tab: undefined }],
  },
  {
    // Redirect-only (see "Agents" below for why): the gate in openChip()
    // sends users with no diagnostic/blueprint purchase to Activate Features
    // instead of an empty deep-diagnostic page.
    id: "deep-diagnostic",
    labelKey: "chipDeepDiagnostic",
    options: [
      { textKey: "chipOptionDeepDiagnostic", action: "redirect", tab: "/diagnostics/deep" },
    ],
  },
  // No "Blueprint" chip and no "Blueprint Mode" button: neither had anywhere
  // real to send you faster than the sidebar's Blueprint link already does.
  // No "Integration" chip either: the "connect your tools to..." icon row
  // right below the input already opens the same Connectors popup.
  {
    id: "workflow",
    labelKey: "chipWorkflow",
    options: [
      { textKey: "chipOptionWorkflow", action: "redirect", tab: "/workflows" },
    ],
  },
  {
    // Redirect-only: to actually talk to an agent, switch to it via the
    // Agent Selector (top-left) — that's a better experience than a canned
    // "help me configure an agent" prompt. This chip's job is just to jump
    // to the Agents page for deployment status, tools, and activity, none
    // of which the console itself surfaces.
    id: "agents",
    labelKey: "chipAgents",
    options: [
      { textKey: "chipOptionAgents", action: "redirect", tab: "/agents" },
    ],
  },
]

const MAX_VISIBLE_INTEGRATIONS = 4

/** Room member strip — who @ can reach in this room (deployed agents only). */
/** The iOS agent lists open with Aira, the chief of staff the others report to. */
const airaFirst = <T extends { type: string }>(list: T[]) =>
  [...list].sort((a, b) => Number(b.type === "chief_of_staff") - Number(a.type === "chief_of_staff"))

/** The Room's mark on the phone: every agent packed into one honeycomb (3, 4, 3), Aira in the middle. */
function RoomCluster({ candidates }: { candidates: MentionCandidate[] }) {
  const [aira, ...rest] = candidates
  const top = rest.slice(0, 3)
  // Aira takes the second place of the middle row, the closest there is to the centre.
  const middle = [...rest.slice(3, 4), aira, ...rest.slice(4, 6)]
  const rows = [top, middle, rest.slice(6)].filter((row) => row.length > 0)
  return (
    <span role="img" aria-label={`Room with ${candidates.length} agents`} className="flex flex-col items-center">
      {rows.map((row, i) => (
        <span key={i} className={`flex ${i > 0 ? "-mt-[8px]" : ""}`}>
          {row.map((c) => (
            <span key={c.type} className="-mx-[3px] inline-flex rounded-full bg-[#0e1315] p-[2px]">
              <AgentAvatar type={c.type} size={52} />
            </span>
          ))}
        </span>
      ))}
    </span>
  )
}

function RoomMembers({ candidates }: { candidates: MentionCandidate[] }) {
  // On the phone the portraits and the roster line crowded the composer: one small pill says who is here.
  const ios = useIosApp()
  if (ios && candidates.length > 0) {
    return (
      <div data-room-members className="mb-2 flex w-full justify-center">
        <span className="rounded-full bg-[rgb(214_234_240/0.08)] px-3 py-1 text-[12px] text-white/60">
          {candidates.length} {candidates.length === 1 ? "agent" : "agents"}
        </span>
      </div>
    )
  }
  if (candidates.length === 0) {
    return (
      <div data-room-members className="mb-2 flex w-full items-center justify-center gap-2 text-[12px] font-light text-white/35">
        Room — no deployed agents yet · deploy one from Agents to @mention it here
      </div>
    )
  }
  return (
    <div data-room-members className="mb-2 flex w-full flex-wrap items-center justify-center gap-2 text-[12px] font-light text-white/45">
      {/* Gap, not overlap — these portraits aren't uniformly face-centered
          (chief_of_staff needs its own objectPosition crop, see
          AgentAvatar.tsx), so overlapping them let one neighbour's edge
          swallow most of another's face. An evenly spaced row keeps every
          portrait fully legible regardless of how each was cropped. */}
      <span className="flex items-center gap-1">
        {candidates.map((c) => (
          <span key={c.type} className="rounded-full ring-1 ring-surface-1">
            <AgentAvatar type={c.type} size={22} />
          </span>
        ))}
      </span>
      <span>
        Room · {candidates.map((c) => c.name).join(", ")} · type @ or a name to mention
      </span>
    </div>
  )
}

/** The phone has no agent list: agents are called with @. */
const iosPlaceholder = (say: Say) => say("Message, or @ an agent", "Tulis pesan, atau @ agen")

/** The app greets in two words, by the hour. */
function greeting(say: Say): string {
  const h = new Date().getHours()
  return h < 12 ? say("Good morning", "Selamat pagi") : h < 18 ? say("Good afternoon", h < 15 ? "Selamat siang" : "Selamat sore") : say("Good evening", "Selamat malam")
}

export default function ConsolePage() {
  const t = useTranslations('console')
  const say = useSay()
  const router = useRouter()
  const { openSettingsModal } = useSettingsModal()
  const { agentTarget, setAgentTarget } = useMode()
  const [iosTab, setIosTab] = useState<"chat" | "agents">("chat")
  const [agentSheetOpen, setAgentSheetOpen] = useState(false)
  const { activeWorkspaceId } = useWorkspaceContext()

  // UI-only state
  // Starts false so a reload keeps landing you back in your last thread
  // (Phase 1's exit gate) — Mission Control is one click away, not the
  // thing that overrides that guarantee.
  const [showMissionControl, setShowMissionControl] = useState(false)
  // Agent Team the Room is scoped to (ADR-020); none = all deployed agents.
  const {
    teams: agentTeams,
    team: roomTeam,
    teamId: roomTeamId,
    setTeamId: setRoomTeamId,
    createGroup,
    saveGroup,
    removeGroup,
  } = useRoomTeam()
  const [groupModal, setGroupModal] = useState<"create" | "edit" | null>(null)
  const [toasts, setToasts] = useState<Toast[]>([])
  const [activeChip, setActiveChip] = useState<string | null>(null)
  const [dropdownPos, setDropdownPos] = useState({ top: 0, left: 0 })
  const [inputValue, setInputValue] = useState("")
  const [connectorsOpen, setConnectorsOpen] = useState(false)
  const [uploadMenuOpen, setUploadMenuOpen] = useState(false)

  // Time-aware hero greeting — resolved on mount from the viewer's local
  // clock, never during render, so SSR and hydration always agree on the
  // neutral fallback first and only the client personalizes it.
  const [welcomeKey, setWelcomeKey] = useState("welcomeHeading")
  useEffect(() => {
    const h = new Date().getHours()
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setWelcomeKey(
      h >= 5 && h < 12 ? "welcomeMorning"
      : h >= 12 && h < 17 ? "welcomeAfternoon"
      : h >= 17 && h < 22 ? "welcomeEvening"
      : "welcomeNight",
    )
  }, [])

  // Refs
  const scrollContainerRef = useRef<HTMLDivElement>(null)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const chipsWrapRef = useRef<HTMLDivElement>(null)
  const ios = useIosApp()
  const [historyOpen, setHistoryOpen] = useState(false)
  const [railOpen, setRailOpen] = useState(false)

  // iOS: drag from the left edge to open the history panel, like the Claude app.
  useEffect(() => {
    if (!ios) return
    let start: { x: number; y: number } | null = null
    const down = (e: TouchEvent) => {
      const t = e.touches[0]
      start = t.clientX <= 32 ? { x: t.clientX, y: t.clientY } : null
    }
    const move = (e: TouchEvent) => {
      if (!start) return
      const t = e.touches[0]
      const dx = t.clientX - start.x
      const dy = Math.abs(t.clientY - start.y)
      if (dx > 56 && dx > dy * 1.5) {
        start = null
        setHistoryOpen(true)
      } else if (dy > 40) start = null
    }
    const end = () => {
      start = null
    }
    document.addEventListener("touchstart", down, { passive: true })
    document.addEventListener("touchmove", move, { passive: true })
    document.addEventListener("touchend", end, { passive: true })
    return () => {
      document.removeEventListener("touchstart", down)
      document.removeEventListener("touchmove", move)
      document.removeEventListener("touchend", end)
    }
  }, [ios])
  const dropdownRef = useRef<HTMLDivElement>(null)

  // "With AI" entry from the workspace empty-state: a draft prompt stashed in
  // localStorage becomes the console input (consumed once, then cleared).
  useEffect(() => {
    try {
      const draft = localStorage.getItem("aivory:console:draft")
      if (draft) {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setInputValue(draft)
        localStorage.removeItem("aivory:console:draft")
        setTimeout(() => textareaRef.current?.focus(), 50)
      }
    } catch {}
  }, [])

  const addToast = useCallback((type: Toast["type"], message: string) => {
    const id = Math.random().toString(36).slice(2)
    setToasts(p => [...p, { id, type, message }])
    setTimeout(() => setToasts(p => p.filter(t => t.id !== id)), 4000)
  }, [])

  // Hooks that stay in page.tsx (return values used in JSX)
  const { agenticState, processEvent, reset: resetAgentic } = useAgenticStream()
  const { pendingRoute, triggerClassification, dismissRoute, acceptRoute } = useIntentRouter()

  // Extracted hooks
  const { attachments, setAttachments, isDragging, handleFileSelect } = useFileUpload(addToast)
  // Deployed agents and the Room's members (narrowed to the picked group). Defined
  // before useChat: the room turn tells every agent who is in the room.
  const { deployments } = useAgentDeployments()
  const roomAgents = useMemo(() => getMentionCandidates(deployments), [deployments])
  const mentionCandidates = useMemo(
    () => filterCandidatesByTeam(roomAgents, roomTeam),
    [roomAgents, roomTeam],
  )

  const {
    messages,
    sessions,
    sessionsByAgent,
    currentSessionId,
    isStreaming,
    streamingAgentType,
    followUpSuggestions,
    setFollowUpSuggestions,
    isClarification,
    handleSend,
    handleSendRoom,
    stopStreaming,
    handleNewChat,
    startDirectChat,
    inRoom,
    roomSessionId,
    enterRoom,
    switchSession,
    deleteThread,
    replyTo,
    setReplyTo,
    decideApproval,
  } = useChat({
    attachments,
    clearAttachments: () => setAttachments([]),
    processEvent,
    resetAgentic,
    triggerClassification,
    addToast,
    teamId: roomTeamId,
    roomMembers: mentionCandidates,
  })

  // A decision already rendered inline in this open thread must not also
  // show up in the rail — same approval, one place, not two.
  const inlineApprovalIds = messages
    .filter((m) => m.pendingApproval)
    .map((m) => m.pendingApproval!.id)
  const {
    byAgent: notificationsByAgent,
    approvalsLoaded,
    approvalsError,
    retryApprovals: refetchApprovals,
    resolveApproval,
  } = useNotificationFeed({ sessionsByAgent, currentSessionId, excludeApprovalIds: inlineApprovalIds })
  // The conversation rests on its last message: opening a thread, coming back to the app, a new
  // reply and every streamed chunk land at the bottom, unless the person has scrolled up to read.
  // One rule shared with Rooms (hooks/useOpenAtBottom.ts, docs/IOS-UI-RULES.md rule 7).
  const hasMessages = messages.length > 0
  const { stick: stickToBottom, pin: jumpToBottom, resume: followNewest } = useOpenAtBottom(scrollContainerRef, currentSessionId, hasMessages)
  useEffect(() => {
    // Sending puts the reader back at the end; a streamed reply follows only while they are there.
    if (messages[messages.length - 1]?.role === "user") followNewest()
    else if (stickToBottom.current) jumpToBottom()
  }, [messages, stickToBottom, jumpToBottom, followNewest])
  const { byAgentType: activeRunsByAgentType } = useActiveRuns()
  const {
    stuck: stuckTasks,
    stoppingId: stoppingTaskId,
    stopError: stopTaskError,
    stopTask,
  } = useStuckTasks(agentTarget)

  // Room mode (Mission Control chat room): only deployed agents are
  // mentionable — @ expands to this list, sends fan out in parallel.
  // The Room is its own thread (a group chat with the deployed agents), not a
  // composer mode over the Direct thread — so the mode simply follows which thread is open.
  // Derived from the open thread, never stored: Group = the multi-agent Room,
  // Agents = a thread with one agent, Direct = the regular Aivory Console chat.
  const chatMode: ConsoleChatMode = inRoom ? "room" : agentTarget ? "agents" : "direct"

  // The agent the "Agents" tab returns to: the last one the user was on.
  const lastAgentRef = useRef<string | null>(null)
  useEffect(() => {
    if (agentTarget && !inRoom) lastAgentRef.current = agentTarget
  }, [agentTarget, inRoom])

  // @mention tracking for the empty-state composer (the threaded view uses
  // ChatInput's own built-in mention support).
  const emptyMention = useAgentMention({
    textareaRef,
    candidates: mentionCandidates,
    enabled: inRoom || ios,
  })

  const selectEmptyMention = useCallback((c: MentionCandidate) => {
    const el = textareaRef.current
    const caret = el?.selectionStart ?? inputValue.length
    const applied = emptyMention.applyMention(c, inputValue, caret)
    if (!applied) {
      emptyMention.closeMenu()
      return
    }
    setInputValue(applied.text)
    emptyMention.closeMenu()
    emptyMention.focusAndRestore(applied.caret)
  }, [emptyMention, inputValue])

  // Empty-state composer keys: mention menu first (↑/↓/Enter/Tab/Esc),
  // plain Enter sends (room-aware via handleSendWithWorkspace).
  const handleEmptyKeyDown = (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (emptyMention.menuOpen) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault()
        const n = emptyMention.mentionList.length
        if (n > 0) {
          emptyMention.setMentionIndex(
            (emptyMention.mentionIndex + (e.key === "ArrowDown" ? 1 : -1) + n) % n,
          )
        }
        return
      }
      if (e.key === "Enter" || e.key === "Tab") {
        const pick = emptyMention.mentionList[emptyMention.mentionIndex]
        if (pick && e.key === "Enter" && mentionIsComplete(emptyMention.mentionQuery, pick)) {
          // "@all" is already fully typed: Enter sends instead of re-selecting it.
          emptyMention.closeMenu()
        } else if (pick) {
          e.preventDefault()
          selectEmptyMention(pick)
          return
        }
      }
      if (e.key === "Escape") {
        e.preventDefault()
        emptyMention.closeMenu()
        return
      }
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault()
      if (inputValue.trim() || attachments.length > 0) {
        handleSendWithWorkspace(inputValue, attachments)
      }
    }
  }

  // Whoever is actually answering — named in the thinking indicator so a
  // room with several agents says who's busy, not just "Aivory".
  const activeAgentName = agentTarget
    ? PREBUILT_AGENTS.find((a) => a.type === agentTarget)?.name ?? agentTarget
    : "Aivory"

  // Shown immediately in the chat pane the moment an undeployed agent is
  // open — Aivory Console itself has no deployment concept, so it never
  // qualifies.
  const activeAgentChannels = agentTarget ? deployments.filter((d) => d.agentType === agentTarget) : []
  const showDeployNotice = agentTarget !== null && activeAgentChannels.length === 0

  // Workspace create via Console (Phase B.3): `Add Acme lead to Leads DB` → POST /api/workspace/demo/database
  const tryWorkspaceCreate = useCallback(async (text: string) => {
    const m = text.match(/add\s+(.+?)\s+to\s+(leads|workspace|database)\s*(db)?/i)
    if (!m) return false
    const title = m[1].trim().replace(/^["']|["']$/g, "")
    if (!title) return false
    try {
      const r = await fetch(`/api/workspace/demo/database`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...collabAuthHeaders() },
        body: JSON.stringify({ title, priority: "High", assignee: activeAgentName }),
      })
      if (r.ok) {
        addToast("success", `Added "${title}" to Leads DB`)
        return true
      }
    } catch {}
    return false
  }, [activeAgentName, addToast])

  // Free preview: the Console is visible but sending opens the upgrade
  // prompt (the message stays in the composer). The server refuses it anyway.
  const isFree = useIsFreeAccount()

  const handleSendWithWorkspace = useCallback(
    async (text: string, atts: Attachment[]) => {
      if (isFree) {
        requestUpgrade({ feature: "AI Console" })
        return
      }
      const clearComposer = () => {
        setInputValue("")
        if (textareaRef.current) textareaRef.current.style.height = "auto"
        setAttachments([])
      }
      if (await tryWorkspaceCreate(text)) {
        clearComposer()
        return
      }
      // iOS app: no agent list on the phone, so an agent is called with @ (or by name), and a bare
      // follow-up stays with the agent that just answered. Anything else goes to the Console.
      if (ios && !inRoom && !isConsoleMention(text)) {
        const isDeployed = (t: string) => mentionCandidates.some((c) => c.type === t)
        const mentioned = parseAgentMentions(text, mentionCandidates)
        const named = mentioned.length === 0 ? resolveNamedAgents(text, mentionCandidates) : []
        const holding = inferRoomFallback(messages).filter((t) => t !== "chief_of_staff" && isDeployed(t))
        const targets = mentioned.length > 0 ? mentioned : named.length > 0 ? named : holding
        if (targets.length > 0) {
          emptyMention.closeMenu()
          saveRoomSticky(targets)
          clearComposer()
          await handleSendRoom(text, atts, targets, await fetchLedgerHint(currentSessionId, targets))
          return
        }
      }
      if (inRoom) {
        emptyMention.closeMenu()
        if (isConsoleMention(text)) {
          handleSend(text, atts)
          clearComposer()
          return
        }
        const mentioned = parseAgentMentions(text, mentionCandidates)
        // "Absen satu-satu" / introductions: everyone answers for themselves, each in
        // their own bubble, even if the user only @mentioned one agent.
        const roundIntent = mentionCandidates.length > 1 ? detectRoundIntent(text) : null
        if (roundIntent) {
          const everyone = expandToRoom(mentioned, mentionCandidates)
          saveRoomSticky(everyone)
          await handleSendRoom(text, atts, everyone, await fetchLedgerHint(currentSessionId, everyone), roundIntent)
        } else if (mentioned.length > 0) {
          saveRoomSticky(mentioned)
          await handleSendRoom(
            text,
            atts,
            mentioned,
            await fetchLedgerHint(currentSessionId, mentioned),
          )
        } else if (resolveNamedAgents(text, mentionCandidates).length > 0) {
          // Name-called ("panggilkan Lex", "tanya Teo"): same mention
          // semantics as @ — the named agent answers in its own bubble via
          // handleSendRoom, instead of the fallback agent delegating behind
          // the scenes and narrating the result.
          const named = resolveNamedAgents(text, mentionCandidates)
          saveRoomSticky(named)
          await handleSendRoom(
            text,
            atts,
            named,
            await fetchLedgerHint(currentSessionId, named),
          )
        } else {
          // No @mention: continue with whoever holds the floor in this
          // thread (e.g. answering Lex's questions goes back to Lex), else
          // the thread's own agent (direct-origin threads carry no
          // per-bubble attribution), else a recent room sticky, else treat it
          // like @all — the room stays the room. The console brain is only
          // ever reached via the explicit @aivory/@console escape hatch
          // above (isConsoleMention), never as a silent fallback.
          // Deployed-only: a disconnected agent fails loudly via toast
          // instead of hanging a bubble.
          const isDeployed = (t: string) => mentionCandidates.some((c) => c.type === t)
          let targets = inferRoomFallback(messages).filter(isDeployed)
          if (targets.length === 0) {
            const threadAgent = sessions.find((s) => s.id === currentSessionId)?.agentType ?? null
            if (threadAgent && isDeployed(threadAgent)) targets = [threadAgent]
          }
          if (targets.length === 0) {
            targets = loadRoomSticky().filter(isDeployed)
          }
          if (targets.length === 0 && mentionCandidates.length > 0) {
            targets = mentionCandidates.map((c) => c.type)
          }
          if (targets.length > 0) {
            saveRoomSticky(targets)
            await handleSendRoom(
              text,
              atts,
              targets,
              await fetchLedgerHint(currentSessionId, targets),
            )
          } else {
            handleSend(text, atts)
          }
        }
        clearComposer()
        return
      }
      handleSend(text, atts)
      // Enter in the empty-state composer lands here; only the send button
      // used to clear it, so the draft stayed and the next message was
      // inserted into it ("apa kabapa kabar?r?").
      clearComposer()
    },
    [isFree, ios, tryWorkspaceCreate, inRoom, emptyMention, mentionCandidates, handleSendRoom, handleSend, setAttachments, messages, sessions, currentSessionId],
  )

  // Fetch connected integrations from store
  const connectedIntegrations = listConnections("default")
    .filter(conn => conn.status === "connected")
    .map(conn => {
      const app = APP_CATALOG.find(a => a.id === conn.appId)
      return {
        id: conn.id,
        name: conn.displayName || conn.appName,
        iconPath: app?.iconPath || "",
        appId: conn.appId,
      }
    })

  const fallbackIcons = APP_CATALOG.slice(0, MAX_VISIBLE_INTEGRATIONS).map(app => ({
    id: app.id,
    name: app.name,
    iconPath: app.iconPath || "",
    appId: app.id,
  }))

  const displayIntegrations = connectedIntegrations.length > 0
    ? connectedIntegrations.slice(0, MAX_VISIBLE_INTEGRATIONS)
    : fallbackIcons

  const overflowCount = connectedIntegrations.length > MAX_VISIBLE_INTEGRATIONS
    ? connectedIntegrations.length - MAX_VISIBLE_INTEGRATIONS
    : 0

  const openChip = (chip: ChipData, chipEl: HTMLButtonElement) => {
    // A chip with exactly one redirect option has nothing to choose between —
    // skip the submenu and navigate straight there.
    if (chip.options.length === 1 && chip.options[0].action === "redirect" && chip.options[0].tab) {
      // Deep Diagnostic is a one-time paid unlock ($79, or bundled into the
      // $249 Blueprint+Roadmap purchase — see Activate Features in Settings).
      // A user with neither has nothing to see on the diagnostic page yet,
      // so open the purchase modal instead of an empty diagnostic screen.
      if (chip.id === "deep-diagnostic") {
        const user = getUser()
        if (!user?.has_diagnostic && !user?.has_blueprint) {
          openSettingsModal("purchases")
          return
        }
      }
      router.push(chip.options[0].tab)
      return
    }
    if (!chipsWrapRef.current) return
    const chipId = chip.id
    if (activeChip === chipId) {
      setActiveChip(null)
      return
    }
    const chipRect = chipEl.getBoundingClientRect()
    const wrapRect = chipsWrapRef.current.getBoundingClientRect()
    setDropdownPos({
      top: chipRect.bottom - wrapRect.top + 10,
      left: chipRect.left - wrapRect.left + chipRect.width / 2,
    })
    setActiveChip(chipId)
  }

  const handleChipOption = (option: ChipOption) => {
    if (option.action === "assist") {
      setInputValue(t(option.textKey))
      requestAnimationFrame(() => {
        if (textareaRef.current) {
          textareaRef.current.style.height = "auto"
          textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 180)}px`
          textareaRef.current.focus()
        }
      })
    }
    if (option.action === "redirect" && option.tab) {
      router.push(option.tab)
    }
    setActiveChip(null)
  }

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      const target = event.target as Node
      if (dropdownRef.current && !dropdownRef.current.contains(target)) {
        setActiveChip(null)
      }
    }
    document.addEventListener("mousedown", handleOutsideClick)
    return () => document.removeEventListener("mousedown", handleOutsideClick)
  }, [])

  const activeChipData = CHIPS.find((chip) => chip.id === activeChip)

  // Same "open this agent's most recent thread, or start one" logic
  // AgentColumn's own rows already run — duplicated here rather than
  // threaded through as a shared prop, same independence the column/rail
  // already keep from each other (see AgentRail's own copy of channel
  // filtering, for instance).
  // Everything every agent other than the one open in the rail has for
  // you, so a Room turn that parks (say) Lex's CRM write, or a new reply
  // from Lex, is visible while the rail is on Aira. Same merged feed as the
  // agent-column badges, so the two always agree.
  const elsewhereWaiting = summarizeElsewhere(
    notificationsByAgent,
    agentTarget,
    (key) => PREBUILT_AGENTS.find((a) => a.type === key)?.name ?? key,
  )

  // Returns true when it went back into a conversation the agent already had.
  const openAgentFromMissionControl = (type: string | null): boolean => {
    setShowMissionControl(false)
    // Only a thread the agent OWNS: sessionsByAgent also lists Room and Console
    // threads under every agent that spoke in them, and the newest of those is
    // usually the group Room — "Go to Lex" used to land back in it.
    const own = pickDirectThread(sessionsByAgent[type ?? "null"] ?? [], type, roomSessionId)
    if (own) {
      switchSession(own.id)
      setAgentTarget(type)
      return true
    }
    startDirectChat()
    setAgentTarget(type)
    return false
  }

  const changeChatMode = (mode: ConsoleChatMode) => {
    // No toast here — entering Room is announced by the Room card in the
    // rail notification feed instead (a top toast overlapped the header).
    if (mode === "room") {
      setShowMissionControl(false)
      enterRoom()
    } else if (mode === "direct") {
      openAgentFromMissionControl(null)
    } else {
      openAgentFromMissionControl(lastAgentRef.current ?? mentionCandidates[0]?.type ?? null)
    }
  }

  // The iOS dock has its own Room tab. It waits for the restored thread before switching, so it opens
  // the saved Room rather than starting a new one.
  useEffect(() => {
    if (!currentSessionId) return
    const apply = () => {
      const wish = takeConsoleWish()
      if (wish === "room" && !inRoom) changeChatMode("room")
      else if (wish === "direct" && inRoom) changeChatMode("direct")
    }
    apply()
    window.addEventListener(CONSOLE_WISH_EVENT, apply)
    return () => window.removeEventListener(CONSOLE_WISH_EVENT, apply)
  })
  useEffect(() => {
    if (!inRoom) return
    document.documentElement.dataset.room = "1"
    return () => {
      delete document.documentElement.dataset.room
    }
  }, [inRoom])

  const railElement = (
    <AgentRail
      workspaceId={activeWorkspaceId}
      agentTarget={agentTarget}
      notifications={notificationsByAgent[agentTarget ?? "null"] ?? []}
      approvalsError={approvalsError}
      onRetryApprovals={refetchApprovals}
      onOpenThread={(sessionId) => {
        setShowMissionControl(false)
        switchSession(sessionId)
      }}
      onResolveApproval={resolveApproval}
      deployments={deployments}
      activeRun={agentTarget ? activeRunsByAgentType[agentTarget] : undefined}
      stuckTasks={stuckTasks}
      onStopTask={stopTask}
      stoppingTaskId={stoppingTaskId}
      stopTaskError={stopTaskError}
      inRoom={inRoom}
      roomMembers={mentionCandidates}
      elsewhere={elsewhereWaiting}
      feed={notificationsByAgent}
      onOpenAgent={openAgentFromMissionControl}
    />
  )

  return (
    <OfficeShell
      agentColumn={
        <AgentColumn
          sessionsByAgent={sessionsByAgent}
          notificationsByAgent={notificationsByAgent}
          notificationsLoaded={approvalsLoaded}
          deployments={deployments}
          currentSessionId={currentSessionId}
          agentTarget={agentTarget}
          streamingAgentType={streamingAgentType}
          activeRunsByAgentType={activeRunsByAgentType}
          setAgentTarget={setAgentTarget}
          switchSession={switchSession}
          deleteThread={deleteThread}
          handleNewChat={startDirectChat}
          roomSessionId={roomSessionId}
          missionControlActive={showMissionControl}
          onOpenMissionControl={() => setShowMissionControl(true)}
          onExitMissionControl={() => setShowMissionControl(false)}
        />
      }
      rail={railElement}
    >
    <div data-console-root className="flex flex-col h-full bg-surface-1">
      {ios && (
        <IosConsoleHeader
          onNew={handleNewChat}
          onHistory={() => setHistoryOpen(true)}
          onPickAgent={() => setAgentSheetOpen(true)}
          onPanel={() => setRailOpen(true)}
          agentType={inRoom ? null : agentTarget}
          agentName={inRoom ? "Room" : activeAgentName}
          inRoom={inRoom}
        />
      )}
      {ios && (
        <IosAgentSheet
          open={agentSheetOpen}
          agents={airaFirst(mentionCandidates).map((c) => ({ type: c.type, name: c.name, title: c.title }))}
          current={inRoom ? null : agentTarget}
          inRoom={inRoom}
          onRoom={() => changeChatMode("room")}
          onPick={openAgentFromMissionControl}
          onClose={() => setAgentSheetOpen(false)}
        />
      )}
      {ios && (
        <IosRailPanel open={railOpen} onClose={() => setRailOpen(false)}>
          {cloneElement(railElement, { collapsed: false, onToggleCollapse: () => setRailOpen(false) } as Partial<ComponentProps<typeof AgentRail>>)}
        </IosRailPanel>
      )}
      {ios && (
        <IosHistoryPanel
          open={historyOpen}
          sessions={sessions}
          currentSessionId={currentSessionId}
          onClose={() => setHistoryOpen(false)}
          onNew={handleNewChat}
          onOpen={switchSession}
          onDelete={deleteThread}
        />
      )}
      {showMissionControl ? (
        <div className="flex h-12 shrink-0 items-center border-b border-transparent bg-surface-1/70 px-6 backdrop-blur-xl">
          {/* Not <h2> — a global `main h2` style overrides Tailwind's own
              font-size on any heading tag here. */}
          <span className="text-[13px] font-medium leading-none text-white/55">{t('missionControl')}</span>
        </div>
      ) : (
        <ConsoleTopBar
          onNewChat={handleNewChat}
          chatMode={chatMode}
          onChatModeChange={changeChatMode}
          roomCount={mentionCandidates.length}
          teams={agentTeams}
          teamId={roomTeamId}
          onTeamChange={setRoomTeamId}
          onNewGroup={() => setGroupModal("create")}
          onEditGroup={() => setGroupModal("edit")}
        />
      )}

      {!showMissionControl && showDeployNotice && <AgentDeployNotice agentName={activeAgentName} />}

      <div className="flex-1 flex flex-col overflow-hidden h-full">
        {showMissionControl ? (
          <MissionControl
            workspaceId={activeWorkspaceId}
            sessionsByAgent={sessionsByAgent}
            notificationsByAgent={notificationsByAgent}
            deployments={deployments}
            streamingAgentType={streamingAgentType}
            activeRunsByAgentType={activeRunsByAgentType}
            onOpenAgent={openAgentFromMissionControl}
          />
        ) : messages.length === 0 ? (
          <div data-console-empty className="flex min-h-full items-start justify-center px-6 pt-[12vh]">
            <div data-console-empty-inner className="flex w-full max-w-[800px] flex-col items-center">
              <div
                hidden={ios && !inRoom && iosTab === "agents" && !agentTarget}
                data-console-greeting
                className="mb-8 flex items-center justify-center gap-3 [animation:fadeUp_0.55s_0s_cubic-bezier(0.22,1,0.36,1)_both]"
              >
                {/* The new brand mark artwork is vertically centered in its
                    viewBox, so plain flex centering aligns it with the text —
                    no manual nudge (the old mark sat high and needed one). */}
                <span className="inline-flex">
                  {ios && inRoom && !agentTarget && mentionCandidates.length > 0 ? (
                    <RoomCluster candidates={airaFirst(mentionCandidates)} />
                  ) : (
                    <AgentAvatar type={agentTarget} size={ios ? 80 : 48} />
                  )}
                </span>
                <h1
                  className="font-light"
                  style={{
                    fontFamily: "var(--font-manrope), sans-serif",
                    fontWeight: 300,
                    fontSize: "clamp(24px, 3.5vw, 32px)",
                    letterSpacing: "-0.02em",
                    color: "rgba(255,255,255,0.92)",
                    lineHeight: 1.1,
                    margin: 0,
                  }}
                >
                  {ios ? (agentTarget ? say(`Ask ${activeAgentName}`, `Tanya ${activeAgentName}`) : greeting(say)) : t(welcomeKey)}
                </h1>
              </div>

              {ios && !inRoom && iosTab === "agents" && !agentTarget && (
                <div data-console-agents role="list" aria-label="Agents">
                  {airaFirst(mentionCandidates).map((c) => (
                      <button
                        key={c.type}
                        type="button"
                        role="listitem"
                        onClick={() => {
                          // Back into the conversation this agent already has (or a new one if it has none),
                          // the same rule the agent switcher uses; only setAgentTarget left a fresh empty thread.
                          // The keyboard only comes up for a fresh conversation. Over an existing one it would
                          // cover the last message the thread is about to rest on.
                          if (!openAgentFromMissionControl(c.type)) {
                            requestAnimationFrame(() => textareaRef.current?.focus())
                          }
                        }}
                      >
                        <AgentAvatar type={c.type} size={64} />
                        <span>{c.name}</span>
                        <small>{c.title}</small>
                      </button>
                    ))}
                </div>
              )}

              {ios && !inRoom && (
                <div data-console-tabs role="tablist" aria-label="Chat or agents">
                  {(["chat", "agents"] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      role="tab"
                      aria-selected={iosTab === tab}
                      onClick={() => {
                        setIosTab(tab)
                        setAgentTarget(null)
                      }}
                    >
                      {tab === "chat" ? say("Chat", "Obrolan") : say("Agents", "Agen")}
                    </button>
                  ))}
                </div>
              )}

              <div data-console-composer className="relative w-full [animation:fadeUp_0.55s_0.13s_cubic-bezier(0.22,1,0.36,1)_both]">
                {inRoom && <RoomMembers candidates={mentionCandidates} />}
                {inRoom && roomTeam && mentionCandidates.length > 1 && !isStreaming && (
                  // A fresh group: one tap has the members say hi and introduce
                  // themselves in their own words, each seeing the earlier ones.
                  <div className="mb-3 mt-1 flex w-full justify-center">
                    <button
                      type="button"
                      onClick={() => {
                        const types = mentionCandidates.map((c) => c.type)
                        saveRoomSticky(types)
                        void handleSendRoom(t('introMessage'), [], types, null, 'rollcall')
                      }}
                      className="group flex h-9 items-center gap-2.5 rounded-full border border-white/10 bg-white/[0.04] pl-1.5 pr-3.5 text-[12.5px] font-medium text-white/85 shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_8px_20px_-12px_rgba(0,0,0,0.8)] transition-[background-color,border-color,transform] duration-150 ease-out hover:border-white/20 hover:bg-white/[0.07] hover:text-white active:scale-[0.97]"
                    >
                      <span aria-hidden="true" className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[radial-gradient(circle_at_80%_85%,#c4562a_0%,transparent_62%),radial-gradient(circle_at_20%_15%,#6b909b_0%,#2b4a55_64%)] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.3)]">
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor">
                          <path d="M10 3c.9 5.200 2.800 7.100 8 8-5.200.9-7.100 2.800-8 8-.9-5.200-2.8-7.100-8-8 5.200-.9 7.100-2.8 8-8z" />
                          <path d="M18.500 14c.4 2.4 1.3 3.300 3.500 3.700-2.2.4-3.1 1.300-3.5 3.800-.4-2.5-1.3-3.4-3.5-3.8 2.2-.4 3.1-1.3 3.5-3.7z" opacity=".6" />
                        </svg>
                      </span>
                      {t('introChip')}
                      <span aria-hidden="true" className="text-white/40 transition-transform duration-150 ease-out group-hover:translate-x-0.5 group-hover:text-white/80">→</span>
                    </button>
                  </div>
                )}
                {emptyMention.menuOpen && (
                  <AgentMentionMenu
                    candidates={emptyMention.mentionList}
                    activeIndex={emptyMention.mentionIndex}
                    onSelect={selectEmptyMention}
                    onHover={emptyMention.setMentionIndex}
                    totalCandidates={mentionCandidates.length}
                    query={emptyMention.mentionQuery}
                  />
                )}
                <div className="console-input-card w-full overflow-hidden">
                {/* Attachment cards from drag & drop */}
                {attachments.length > 0 && (
                  <div className="flex flex-wrap gap-2 px-5 pt-3">
                    {attachments.map((att, i) => (
                      <AttachmentCard
                        key={i}
                        attachment={att}
                        onRemove={() => setAttachments(prev => prev.filter((_, idx) => idx !== i))}
                      />
                    ))}
                  </div>
                )}
                {/* Empty-state composer is the taller two-row layout: message on top
                    (2 rows, grows to 180px), + on the left and send on the right in
                    a toolbar row underneath. The one-row version stays in ChatInput
                    (an ongoing conversation). */}
                <div className="px-5 pt-[14px] pb-1" data-tour="console-composer">
                  <textarea
                    ref={textareaRef}
                    rows={2}
                    value={inputValue}
                    onChange={(e) => {
                      const next = e.target.value
                      const caret = e.target.selectionStart ?? next.length
                      setInputValue(next)
                      emptyMention.checkForMention(next, caret)
                      e.target.style.height = "auto"
                      e.target.style.height = `${Math.min(e.target.scrollHeight, 180)}px`
                    }}
                    onKeyDown={handleEmptyKeyDown}
                    placeholder={ios ? (agentTarget ? say(`Message ${activeAgentName}`, `Pesan ke ${activeAgentName}`) : iosPlaceholder(say)) : inRoom ? t('sendPlaceholderRoom') : t('sendPlaceholder')}
                    className="console-textarea w-full"
                    disabled={isStreaming}
                  />
                </div>
                <div className="flex items-center justify-between px-4 pt-1 pb-3">
                  <button
                    className="console-icon-btn"
                    title={t('uploadFileTitle')}
                    onClick={() => setUploadMenuOpen(o => !o)}
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M12 5v14M5 12h14"/>
                    </svg>
                  </button>
                  <div className="flex items-center gap-2">
                  <MicButton
                    disabled={isStreaming}
                    onError={(msg) => addToast("error", msg)}
                    onText={(text) => {
                      setInputValue((v) => (v && !/\s$/.test(v) ? `${v} ` : v) + text)
                      setTimeout(() => {
                        const el = textareaRef.current
                        if (!el) return
                        el.style.height = "auto"
                        el.style.height = `${Math.min(el.scrollHeight, 180)}px`
                        el.focus()
                      }, 0)
                    }}
                  />
                  <button
                    onClick={() => {
                      if (isStreaming) {
                        stopStreaming()
                        return
                      }
                      if (inputValue.trim() || attachments.length > 0) {
                        handleSendWithWorkspace(inputValue, attachments)
                        setInputValue("")
                        if (textareaRef.current) textareaRef.current.style.height = "auto"
                      }
                    }}
                    className="console-send-btn"
                    aria-label={isStreaming ? t('stop') : t('send')}
                    title={isStreaming ? t('stop') : undefined}
                  >
                    {isStreaming ? (
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                        <rect x="6" y="6" width="12" height="12" rx="2" />
                      </svg>
                    ) : (
                      <SendArrowIcon size={16} />
                    )}
                  </button>
                  </div>
                </div>
                <button
                  onClick={() => setConnectorsOpen(true)}
                  className="console-connect-banner flex items-center justify-between px-4 py-[10px] w-full cursor-pointer transition-opacity hover:opacity-80"
                >
                  <div
                    className="flex items-center gap-[7px] text-[12.5px]"
                    style={{ color: "rgba(255,255,255,0.28)" }}
                  >
                    <span>{t('connectToolsTo')}</span>
                    <Image 
                      src={asset("/Aivory_logo_2026.svg?v=20261104")} 
                      alt="Aivory" 
                      width={48} 
                      height={12} 
                      className="object-contain opacity-50" 
                    />
                    <div className="flex items-center gap-[5px]">
                      {displayIntegrations.map((integration) => (
                        <div
                          key={integration.id}
                          title={integration.name}
                          className="flex h-[24px] w-[24px] shrink-0 items-center justify-center rounded-full bg-surface-3 transition-transform duration-150 hover:scale-110 overflow-hidden"
                        >
                          {integration.iconPath && (
                            <Image
                              src={asset(integration.iconPath)}
                              alt={integration.name}
                              width={16}
                              height={16}
                            />
                          )}
                        </div>
                      ))}
                      {overflowCount > 0 && (
                        <div className="console-overflow-pill">+{overflowCount}</div>
                      )}
                    </div>
                  </div>
                </button>
              </div>
              {/* Footer under the composer: monthly credit usage, like Claude's. */}
              <div data-console-credit className="flex justify-end px-2 pt-1.5">
                <CreditUsageRing />
              </div>
              <UploadMenu
                isOpen={uploadMenuOpen}
                onClose={() => setUploadMenuOpen(false)}
                onAttach={(attachment) => {
                  setAttachments(prev => [...prev, attachment])
                  setUploadMenuOpen(false)
                }}
                onToast={(msg) => addToast("error", msg)}
              />
            </div>

            <div
              ref={chipsWrapRef}
              data-console-chips
              className="relative mt-3 flex w-full flex-col gap-4 [animation:fadeUp_0.55s_0.20s_cubic-bezier(0.22,1,0.36,1)_both]"
            >
                <div className="flex w-full flex-wrap justify-center gap-2">
                {CHIPS.map((chip) => (
                  <button
                    key={chip.id}
                    onClick={(e) => openChip(chip, e.currentTarget)}
                    className={`console-chip ${activeChip === chip.id ? "console-chip--active" : ""}`}
                  >
                    {t(chip.labelKey)}
                  </button>
                ))}
                {activeChipData && (
                  <div
                    ref={dropdownRef}
                    className="console-dropdown [animation:dropIn_0.18s_cubic-bezier(0.22,1,0.36,1)_both]"
                    style={{
                      top: dropdownPos.top,
                      left: dropdownPos.left,
                      transform: "translateX(-50%)",
                    }}
                  >
                    <div className="flex items-center justify-between border-b border-white/10 px-4 py-[13px]">
                      <div className="text-[13.5px] font-medium text-white/90">
                        {t(activeChipData.labelKey)}
                      </div>
                      <button
                        onClick={() => setActiveChip(null)}
                        className="flex h-[22px] w-[22px] items-center justify-center rounded-full text-white/45 transition hover:bg-white/10 hover:text-white/90"
                      >
                        ✕
                      </button>
                    </div>
                    {activeChipData.options.map((option, index) => (
                      <button
                        key={index}
                        onClick={() => handleChipOption(option)}
                        className={`console-dropdown-item ${index > 0 ? "border-t border-white/10" : ""}`}
                      >
                        {t(option.textKey)}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {/* Today: overdue / due-today tasks on me, linking to Workspace › My tasks. */}
              <TodayTasksCard />
            </div>
          </div>
          </div>
        ) : (
          <>
            <div ref={scrollContainerRef} data-console-messages className="flex-1 overflow-y-auto px-8 py-8 pb-44">
              <div className="max-w-[800px] mx-auto gap-0 flex flex-col">
                {messages.map(m => {
                  const displayAgentName = m.agentName ?? activeAgentName
                  return (
                    <div key={m.id}>
                      <ChatMessage
                        role={m.role}
                        content={m.content}
                        isStreaming={m.isStreaming}
                        statusText={m.statusText}
                        startedAt={m.startedAt}
                        endedAt={m.endedAt}
                        activity={m.activity}
                        attachments={m.attachments}
                        agenticState={m.role === 'assistant' && m.id === messages[messages.length - 1]?.id ? agenticState : undefined}
                        onAcceptRoute={acceptRoute}
                        onDismissRoute={dismissRoute}
                        agentName={displayAgentName}
                        showAgentName={(inRoom || ios) && m.role === 'assistant' && !!m.agentType && m.agentType !== 'chief_of_staff'}
                        agentType={m.agentType ?? agentTarget}
                        replyPreview={m.replyPreview}
                        onReply={() => setReplyTo({ id: m.id, role: m.role, content: m.content, agentName: displayAgentName })}
                        approval={m.pendingApproval ? {
                          id: m.pendingApproval.id,
                          toolName: m.pendingApproval.tool_name,
                          riskTier: m.pendingApproval.risk_tier,
                          outcome: m.approvalOutcome,
                          busy: m.approvalBusy,
                          error: m.approvalError,
                          onApprove: () => decideApproval(m.id, 'approve'),
                          onDeny: () => decideApproval(m.id, 'deny'),
                        } : undefined}
                      />
                    </div>
                  )
                })}
                <div ref={messagesEndRef} />
                {pendingRoute && messages.length > 0 && messages[messages.length - 1]?.role === 'assistant' && !messages[messages.length - 1]?.isStreaming && (
                  <div className="mt-2">
                    <RoutingSuggestBanner 
                      intent={pendingRoute} 
                      onAccept={acceptRoute} 
                      onDismiss={dismissRoute} 
                    />
                  </div>
                )}
                {messages.length > 0 && messages[messages.length - 1].role === "assistant" && !isStreaming && !messages[messages.length - 1]?.isStreaming && (
                  <>
                    {isClarification && followUpSuggestions.length > 0 ? (
                      <div className="mt-3">
                        <ActionList
                          items={followUpSuggestions.map(s => ({ label: s }))}
                          onSelect={(label) => {
                            setFollowUpSuggestions([])
                            handleSendWithWorkspace(label, [])
                          }}
                        />
                      </div>
                    ) : followUpSuggestions.length > 0 ? (
                      <SuggestionChips
                        suggestions={followUpSuggestions}
                        onSelect={(suggestion) => {
                          setFollowUpSuggestions([])
                          handleSendWithWorkspace(suggestion, [])
                        }}
                      />
                    ) : null}
                  </>
                )}
              </div>
            </div>
            <div data-console-dock className="sticky bottom-0 z-10 px-8 pt-2 pb-4" style={{ background: 'linear-gradient(to bottom, transparent, var(--color-surface-1) 24px)' }}>
              <div className="max-w-[800px] mx-auto">
                {inRoom && <RoomMembers candidates={mentionCandidates} />}
                <ChatInput
                  onSend={(text: string, atts: Attachment[]) => handleSendWithWorkspace(text, atts)}
                  disabled={isStreaming}
                  pendingAttachments={attachments}
                  onClearPendingAttachments={() => setAttachments([])}
                  onRemoveAttachment={(i) => setAttachments(prev => prev.filter((_, idx) => idx !== i))}
                  enableMentions={inRoom || ios}
                  mentionCandidates={mentionCandidates}
                  placeholder={ios ? (agentTarget ? say(`Message ${activeAgentName}`, `Pesan ke ${activeAgentName}`) : iosPlaceholder(say)) : inRoom ? t('sendPlaceholderRoom') : undefined}
                  isStreaming={isStreaming}
                  onStop={stopStreaming}
                  replyTo={replyTo}
                  onCancelReply={() => setReplyTo(null)}
                />
              </div>
            </div>
          </>
        )}
      </div>

      {/* Toast container — capped width so a long message can never span
          the header like the old room-mode toast did. */}
      <div data-toasts className="fixed top-4 right-4 z-50 max-w-[min(400px,calc(100vw-2rem))] space-y-2">
        {toasts.map(toast => (
          <div key={toast.id} className={`px-4 py-2 rounded-lg text-sm break-words ${
            toast.type === "success"
              ? "bg-green-900/50 border border-green-700 text-green-300"
              : "bg-red-900/50 border border-red-700 text-red-300"
          }`}>
            {toast.message}
          </div>
        ))}
      </div>

      {isDragging && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center pointer-events-none">
          <div className="px-6 py-4 border-2 border-dashed border-emerald-400 rounded-2xl text-emerald-300 text-lg">
            {t('dropFilesToAttach')}
          </div>
        </div>
      )}

      {connectorsOpen && (
        <div 
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4"
          onClick={() => setConnectorsOpen(false)}
        >
          <div 
            className="relative w-full max-w-[680px] rounded-[28px] border border-white/15 bg-[radial-gradient(520px_340px_at_100%_0%,rgba(95,135,149,0.22),transparent_70%),radial-gradient(460px_340px_at_0%_100%,rgba(196,86,42,0.14),transparent_70%),linear-gradient(180deg,rgba(255,255,255,0.10),rgba(255,255,255,0.045))] p-8 shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_30px_80px_-20px_rgba(0,0,0,0.75)] backdrop-blur-2xl backdrop-saturate-150"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => setConnectorsOpen(false)}
              className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-full text-white/50 transition hover:bg-white/10 hover:text-white/90"
            >
              ✕
            </button>

            <div className="mb-2 text-2xl font-semibold leading-tight text-white/95">{t('connectorsTitle')}</div>
            <div className="mb-6 text-sm text-white/65">
              {t('connectorsSubtitle')}
            </div>

            <div className="grid max-h-[420px] grid-cols-3 gap-3 overflow-y-auto scrollbar-invisible">
              {APP_CATALOG.map((app) => {
                const connection = connectedIntegrations.find(c => c.appId === app.id)
                const isConnected = !!connection
                return (
                  <button
                    key={app.id}
                    onClick={() => {
                      setConnectorsOpen(false)
                      router.push("/integrations")
                    }}
                    className="group relative flex flex-col items-center gap-3 rounded-[18px] border border-white/10 bg-white/[0.06] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] transition-[background-color,border-color,transform] duration-150 ease-out hover:border-white/25 hover:bg-white/[0.12] active:scale-[0.98]"
                  >
                    {isConnected && (
                      <div className="absolute right-2 top-2 flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500/20">
                        <div className="h-2 w-2 rounded-full bg-emerald-400"></div>
                      </div>
                    )}
                    <div className="flex h-12 w-12 items-center justify-center rounded-[14px] border border-white/10 bg-white/[0.08]">
                      {app.iconPath ? (
                        <Image
                          src={asset(app.iconPath)}
                          alt={app.name}
                          width={28}
                          height={28}
                          className="object-contain"
                        />
                      ) : (
                        <span className="text-2xl">{app.icon}</span>
                      )}
                    </div>
                    <div className="text-center">
                      <div className="text-sm font-medium text-white/90">{app.name}</div>
                      <div className="mt-1 line-clamp-2 text-xs text-white/60">
                        {app.description}
                      </div>
                    </div>
                  </button>
                )
              })}
            </div>

            <div className="mt-6 flex justify-end">
              <button
                onClick={() => {
                  setConnectorsOpen(false)
                  router.push("/integrations")
                }}
                className="rounded-full border border-white/20 bg-white/[0.10] px-5 py-2.5 text-sm font-medium text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] transition-[background-color,transform] duration-150 ease-out hover:bg-white/[0.18] active:scale-[0.97]"
              >
                {t('manageIntegrations')}
              </button>
            </div>
          </div>
        </div>
      )}

      {groupModal && (
        <RoomGroupModal
          candidates={roomAgents}
          group={groupModal === "edit" ? roomTeam : null}
          onClose={() => setGroupModal(null)}
          onCreate={createGroup}
          onSave={saveGroup}
          onDelete={removeGroup}
        />
      )}
    </div>
    </OfficeShell>
  )
}
