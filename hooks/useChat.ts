'use client'
import { useState, useRef, useEffect, useLayoutEffect, useCallback } from 'react'
import { isRoomThread } from '@/lib/agentThreads'
import { getSessionId, clearSession, generateSessionId, saveSession, getRoomSessionId, saveRoomSessionId, getLastAgent, saveLastAgent } from '@/lib/session'
import { streamConsoleResponse, typewriterStream } from '@/lib/streaming'
import { saveSessionMessages, loadSessionMessages, listSessions, getSession, deleteSession, ChatStorageError } from '@/lib/chatPersistence'
import { fetchRemoteConversations, pushConversationUpsert, pushConversationDelete } from '@/lib/consoleSync'
import { normalizeAssistantText } from '@/lib/normalizeAssistantText'
import { parseLLMResponse } from '@/lib/parseLLMResponse'
import { buildUserContextState, formatUserContextForAI } from "@/lib/userContextState"
import { imageTextBlocks } from '@/lib/imageContext'
import { sendAgentMessage, toolStatusLabel, type ConsolePendingApproval } from '@/lib/agentChat'
import { applyToolEvent, closeSteps, type ActivityStep } from '@/lib/agentActivity'
import { ApprovalResolveError, notifyApprovalsChanged, resolveApproval } from '@/lib/agentApprovals'
import { extractReportTargets, HANDOFF_MAX_EXTRA_TURNS, HANDOFF_MAX_TURNS, planHandoffs } from '@/lib/agentHandoff'
import { isIndependentRound, MAX_PARALLEL_TURNS, orderByArrival, roundRunsInParallel, runRoundTurns } from '@/lib/roomRound'
import { backoffMs, CallGovernor, classifyFailure, type Slot } from '@/lib/callGovernor'
import { rankTargets } from '@/lib/roomPriority'
import { agentAwaitingApproval, agentNameOf, buildRoomPayload, candidateOf, roomTurnText, type MentionCandidate, type RoomHistoryEntry, type RoundIntent } from '@/lib/agentMentions'
import type { TelegramAgentType } from '@/lib/telegramDeploy'
import { useMode } from '@/contexts/ModeContext'
import { useSession } from './useSession'
import { getUser } from '@/lib/auth'
import type { Attachment } from '@/components/UploadMenu'

interface Message {
  id: string
  role: "user" | "assistant"
  content: string
  isStreaming?: boolean
  /** What the agent is doing right now (tool progress), shown while no reply text has arrived. */
  statusText?: string
  /** Live activity of an agent turn: when it started, the tool steps so far, when it ended. */
  startedAt?: number
  endedAt?: number
  activity?: ActivityStep[]
  attachments?: Attachment[]
  pendingApproval?: ConsolePendingApproval | null
  /** Set once the user acts on pendingApproval — hides the buttons, no re-resolve. */
  approvalOutcome?: 'approved' | 'denied' | null
  approvalBusy?: boolean
  /** Set when the decision could not be recorded (shown on the card). */
  approvalError?: string | null
  /** Room mode (Mission Control chat): which deployed agent answered this
   *  bubble. Undefined = direct thread, falls back to the global agentTarget.
   *  Carried per message so one thread can hold several agents' replies. */
  agentType?: string | null
  agentName?: string
  /** WhatsApp-style quote: set when this message was sent as a reply to an
   *  earlier bubble. Display-only — the actual quoted context is folded into
   *  the text sent to the agent at send time, not reconstructed from this. */
  replyPreview?: ReplyTarget
}
export interface ChatSession { id: string; title: string; messages: Message[]; createdAt: number; updatedAt: number; pinned?: boolean; agentType: string | null }

/** What the user picked "Reply" on. `id` lets the composer highlight/clear
 *  against the right bubble; everything else is just quoted into the next
 *  outgoing message so the agent knows which earlier turn this refers to. */
export interface ReplyTarget {
  id: string
  role: "user" | "assistant"
  content: string
  agentName?: string
}

const REPLY_QUOTE_MAX_CHARS = 280

function truncateForQuote(text: string): string {
  const clean = text.trim().replace(/\s+/g, ' ')
  return clean.length > REPLY_QUOTE_MAX_CHARS
    ? `${clean.slice(0, REPLY_QUOTE_MAX_CHARS)}…`
    : clean
}

/** Folds a reply target into the text actually sent to the agent, so it
 *  knows which earlier message this turn refers to even though the bubble
 *  itself only shows the new text (the quote renders separately via
 *  replyPreview). Conversation history already contains the original
 *  message — this line just disambiguates "which one" for the current turn. */
function withReplyContext(text: string, target: ReplyTarget | null): string {
  if (!target) return text
  const who = target.role === "user" ? "User" : (target.agentName ?? "Agent")
  return `[Replying to earlier message from ${who}: "${truncateForQuote(target.content)}"]\n\n${text}`
}

const DEFAULT_SUGGESTIONS = [
  "Can you elaborate on that?",
  "Show me an example",
  "What are the tradeoffs?",
]

interface UseChatParams {
  attachments: Attachment[]
  clearAttachments: () => void
  processEvent: (event: any) => void
  resetAgentic: () => void
  triggerClassification: (userText: string, assistantText: string) => void
  addToast: (type: "error" | "success", msg: string) => void
  /** Agent Team for Room turns (ADR-020); null/undefined = all deployed agents. */
  teamId?: string | null
  /** Everyone in the Room (the picked group, or all deployed agents). Told to each agent so
   *  it knows the roster and roles even when it is the only one answering this round. */
  roomMembers?: MentionCandidate[]
}

/**
 * History saves run inside setState updaters, where a thrown error is not caught by the
 * surrounding try/catch and takes the whole page down ("This page couldn't load").
 * A full localStorage must never do that: the chat keeps working, only history is skipped.
 */
function safeSaveSession(...args: Parameters<typeof saveSessionMessages>): boolean {
  try {
    const saved = saveSessionMessages(...args)
    if (saved) {
      const persisted = getSession(args[0])
      if (persisted && persisted.messages.length > 0) {
        void pushConversationUpsert(persisted)
      }
    }
    return saved
  } catch (e) {
    if (e instanceof ChatStorageError) {
      console.warn("[useChat] chat history not saved: storage is full")
      return false
    }
    throw e
  }
}

const MAX_CALL_RETRIES = 2

export function useChat({
  attachments,
  clearAttachments,
  processEvent,
  resetAgentic,
  triggerClassification,
  addToast,
  teamId,
  roomMembers,
}: UseChatParams) {
  const [messages, setMessages] = useState<Message[]>([])
  const [sessions, setSessions] = useState<ChatSession[]>([])
  const [currentSessionId, setCurrentSessionId] = useState<string>("")
  // The Room's own thread (null until it has been opened once). The console is "in the
  // Room" exactly when that thread is the open one, so a refresh, a sidebar click or New
  // chat can never leave the mode and the thread out of step.
  const [roomSessionId, setRoomSessionId] = useState<string | null>(null)
  // Where Direct was when the Room was opened, so leaving the Room goes back there.
  const directPointerRef = useRef<{ sid: string; agent: string | null } | null>(null)
  const [isStreaming, setIsStreaming] = useState(false)
  // Which agent a reply is actually coming from — captured at send time, so
  // it stays correct even if the user switches to a different agent while
  // this one is still answering (agentTarget itself would have moved on).
  // undefined = nothing streaming; null = Aivory Console itself is streaming
  // (its own agentType) — kept distinct so a finished reply can't be
  // mistaken for Console being busy, since both would otherwise read null.
  const [streamingAgentType, setStreamingAgentType] = useState<string | null | undefined>(undefined)
  const [followUpSuggestions, setFollowUpSuggestions] = useState<string[]>([])
  const [isClarification, setIsClarification] = useState(false)
  // WhatsApp-style "reply to this bubble" — set by clicking Reply on a
  // message, consumed (and cleared) by the next handleSend/handleSendRoom.
  const [replyTo, setReplyTo] = useState<ReplyTarget | null>(null)
  const messagesRef = useRef<Message[]>([])
  // Read at send time so the chain in handleSendRoom sees the live pick.
  const teamIdRef = useRef<string | null>(null)
  useEffect(() => {
    teamIdRef.current = teamId ?? null
  }, [teamId])
  const roomMembersRef = useRef<MentionCandidate[]>([])
  useEffect(() => {
    roomMembersRef.current = roomMembers ?? []
  }, [roomMembers])
  const currentSessionIdRef = useRef<string>("")
  const streamingSessionRef = useRef<string>("")
  // Abort handle for the in-flight turn (console SSE, single agent call, or
  // room chain alike). stopStreaming() aborts it; every send path below
  // treats an aborted turn as a user stop — partial content kept, no error
  // toast — rather than a failure.
  const abortRef = useRef<AbortController | null>(null)
  // One gate for every Room agent call in this tab (priority, adaptive limit, honest queue position).
  const governorRef = useRef(new CallGovernor({ initial: 6, min: 2, max: 10 }))
  const session = useSession(addToast)
  const { agentTarget, setAgentTarget } = useMode()

  // Keep ref in sync with state so handleSend can read current messages without stale closure
  useEffect(() => {
    messagesRef.current = messages
  }, [messages])

  // Lets a reply that resolves after the user has switched threads detect
  // that it's no longer the one on screen — see handleSend's finally blocks.
  useEffect(() => {
    currentSessionIdRef.current = currentSessionId
  }, [currentSessionId])

  /**
   * Cancel the in-flight turn. The running request aborts; whatever content
   * already arrived stays in the bubble (marked done, persisted normally).
   * No-op when nothing is streaming. Safe to call after a thread switch —
   * it stops the background turn, not whatever is on screen.
   */
  const stopStreaming = useCallback(() => {
    abortRef.current?.abort()
  }, [])

  // Session init. A layout effect: it runs before the first paint, so the thread that was open comes
  // back instead of one frame of the empty 'new chat' screen (it only reads local storage).
  useLayoutEffect(() => {
    const sid = getSessionId() || generateSessionId()
    saveSession(sid)
    // Standard fetch-on-mount / sync-from-prop / hydrate-after-mount pattern
    // (functionally correct in this pre-Suspense/pre-React-Query codebase) —
    // not restructuring this component's data flow to satisfy the newer
    // React Compiler style rule; see other documented instances of this.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCurrentSessionId(sid)
    const restored = loadSessionMessages(sid)
    const restoredType = getSession(sid)?.agentType ?? null
    // A reload that lands on a group thread must come back in the Room.
    if (isRoomThread({ id: sid, agentType: restoredType, messages: restored })) {
      saveRoomSessionId(sid)
      setRoomSessionId(sid)
    } else {
      setRoomSessionId(getRoomSessionId())
    }
    if (restored.length > 0) setMessages(restored)
    // Restore which agent this thread belongs to — otherwise a refresh
    // always lands back on the Generalist regardless of what was selected.
    // An agent picked on a thread that has no message yet is not stored with any thread; fall back
    // to the agent that was last selected so a restart comes back to the same agent.
    const inRoomThread = isRoomThread({ id: sid, agentType: restoredType, messages: restored })
    setAgentTarget(restoredType ?? (restored.length === 0 && !inRoomThread ? getLastAgent() : null))
    setSessions(listSessions())
    // Only ever runs once, on mount — setAgentTarget is stable from context.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Cross-device sync (Web <-> iOS): pull remote threads from Postgres on mount
  // and whenever the app/tab returns to foreground, merge newer/missing threads
  // into localStorage, and backfill local-only threads.
  useEffect(() => {
    let cancelled = false
    let inFlight = false
    let lastSyncAt = 0

    const runSync = async () => {
      const now = Date.now()
      if (inFlight || now - lastSyncAt < 4000) return
      inFlight = true
      lastSyncAt = now
      try {
        const remote = await fetchRemoteConversations()
        if (cancelled || (remote.length === 0 && listSessions().length === 0)) return
        const localList = listSessions()
        const localById = new Map(localList.map(s => [s.id, s]))
        const remoteIds = new Set(remote.map(r => r.id))
        let changed = false

        for (const rs of remote) {
          const ls = localById.get(rs.id)
          const remoteNewer = !ls || rs.updatedAt > ls.updatedAt || rs.messages.length > ls.messages.length
          if (remoteNewer && rs.messages.length > 0) {
            try {
              saveSessionMessages(rs.id, rs.messages, rs.agentType)
              changed = true
              if (currentSessionIdRef.current === rs.id) {
                setMessages(rs.messages as Message[])
              }
            } catch { /* ignore storage full */ }
          }
        }

        for (const ls of localList) {
          if (!remoteIds.has(ls.id) && ls.messages.length > 0) {
            void pushConversationUpsert(ls)
          }
        }

        if (changed && !cancelled) {
          setSessions(listSessions())
        }
      } finally {
        inFlight = false
      }
    }

    void runSync()

    const onVisible = () => {
      if (document.visibilityState === 'visible') void runSync()
    }
    const onFocus = () => { void runSync() }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onFocus)
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onFocus)
    }
  }, [])

  // Remember the selected agent (after the restore above has read it).
  useEffect(() => {
    if (!currentSessionId || roomSessionId === currentSessionId) return
    saveLastAgent(agentTarget)
  }, [agentTarget, currentSessionId, roomSessionId])

  const handleSend = useCallback(async (text: string, atts: Attachment[]) => {
    if (!text.trim() && atts.length === 0) return
    setFollowUpSuggestions([])
    setIsClarification(false)

    // Captured and cleared immediately — a reply target belongs to this one
    // outgoing turn, not to whatever the user types next.
    const activeReplyTo = replyTo
    setReplyTo(null)

    const imageAtts = atts.filter(a => a.content?.startsWith('data:image/'))
    const textAtts = atts.filter(a => a.content && !a.content.startsWith('data:image/'))
    const attachmentText = [
      ...textAtts.map(a => `[Attached file: ${a.filename}]\n${a.content}`),
      ...imageAtts.map(a => `[Attached image: ${a.filename} — image preview shown above]`),
    ].join('\n\n')
    const userContent = attachmentText ? `${text}\n\n${attachmentText}` : text
    const userMsg: Message = { id: Date.now().toString(), role: "user", content: userContent, attachments: atts.length > 0 ? atts : undefined, replyPreview: activeReplyTo ?? undefined }
    const assistantId = (Date.now() + 1).toString()
    const placeholderMsg: Message = { id: assistantId, role: "assistant", content: "", isStreaming: true, ...(agentTarget ? { startedAt: Date.now(), activity: [] } : {}) }

    // This request belongs to whichever thread/agent is active right now —
    // captured once, so a later switch can't make the reply land somewhere
    // else. `sentMessagesSnapshot` is this thread's own history plus the
    // placeholder, independent of whatever `messages`/`currentSessionId`
    // become after the user navigates away while this is still in flight.
    const sentSessionId = currentSessionId
    const sentAgentTarget = agentTarget
    const sentMessagesSnapshot = [...messagesRef.current, userMsg, placeholderMsg]

    setMessages(p => [...p, userMsg, placeholderMsg])
    clearAttachments()
    streamingSessionRef.current = sentSessionId
    setIsStreaming(true)
    setStreamingAgentType(agentTarget)
    setFollowUpSuggestions([])
    setIsClarification(false)
    // Fresh abort handle per turn. Cleared in each finally below (guarded so
    // a newer turn's controller is never nuked by an older turn settling).
    const controller = new AbortController()
    abortRef.current = controller
    const signal = controller.signal

    let finalContent = ""
    let streamError = false

    // What the agent actually receives for this turn — the bubble itself
    // stays clean (userContent), the quote renders separately via
    // replyPreview, but the model gets an explicit pointer to which earlier
    // message this is about. Images are described by a vision model first
    // (the agent is text-only); the placeholder bubble is already showing.
    let agentInputText = withReplyContext(userContent, activeReplyTo)
    if (imageAtts.length > 0) {
      try {
        const blocks = await imageTextBlocks(imageAtts, text, signal)
        const agentAttachmentText = [...textAtts.map(a => `[Attached file: ${a.filename}]\n${a.content}`), ...blocks].join('\n\n')
        agentInputText = withReplyContext(`${text}\n\n${agentAttachmentText}`, activeReplyTo)
      } catch {
        // Stopped by the user while the image was being read: nothing was sent.
        setMessages(p => p.filter(m => m.id !== assistantId))
        setIsStreaming(false)
        return
      }
    }
    const allMessages = [...messagesRef.current.filter(m => m.id !== assistantId && m.id !== userMsg.id), userMsg].map(m => ({
      role: m.role,
      content: m.id === userMsg.id ? agentInputText : m.content,
    }))

    // Deployable-agent chat: the reply streams in as the agent writes it (the agent
    // may run tools first, so the placeholder keeps the typing UI until text arrives).
    if (agentTarget) {
      let pendingApproval: ConsolePendingApproval | null = null
      try {
        const result = await sendAgentMessage(
          sentAgentTarget as TelegramAgentType,
          agentInputText,
          sentSessionId,
          signal,
          undefined,
          // Paint the reply as it is written. Only touch the live thread if it is
          // still the one on screen (same guard as the final patch below).
          replySoFar => {
            if (currentSessionIdRef.current === sentSessionId) {
              setMessages(p => p.map(m => m.id === assistantId ? { ...m, content: replySoFar, statusText: undefined } : m))
            }
          },
          tool => {
            if (currentSessionIdRef.current === sentSessionId) {
              setMessages(p => p.map(m => m.id === assistantId
                ? { ...m, statusText: tool.status === 'running' ? toolStatusLabel(tool.name) : m.statusText, activity: applyToolEvent(m.activity ?? [], tool, Date.now()) }
                : m))
            }
          }
        )
        // Same guard as the room path: a non-string reply would throw
        // during ChatMessage render and unmount the page.
        if (typeof result.reply !== "string" || !result.reply.trim()) {
          throw new Error("Agent returned an empty reply.")
        }
        finalContent = result.reply
        pendingApproval = result.pendingApproval ?? null
        // Only touch the live thread if it's still the one on screen — if
        // the user switched away, this would otherwise patch whatever
        // thread they're now looking at instead of the one that answered.
        if (currentSessionIdRef.current === sentSessionId) {
          setMessages(p => p.map(m => m.id === assistantId ? { ...m, content: finalContent, isStreaming: false, statusText: undefined, ...(m.startedAt ? { endedAt: Date.now(), activity: closeSteps(m.activity ?? [], Date.now()) } : {}), pendingApproval } : m))
        }
      } catch (error) {
        if (signal.aborted) {
          // User stop: keep the (empty) bubble as a stopped turn and let
          // the finally below persist it — no error toast, no removal.
          if (currentSessionIdRef.current === sentSessionId) {
            setMessages(p => p.map(m => m.id === assistantId ? { ...m, isStreaming: false } : m))
          }
        } else {
          addToast("error", error instanceof Error ? error.message : "Agent is unavailable right now.")
          if (currentSessionIdRef.current === sentSessionId) {
            setMessages(p => p.filter(m => m.id !== assistantId))
          }
          streamError = true
        }
      } finally {
        if (abortRef.current === controller) abortRef.current = null
        if (streamingSessionRef.current === sentSessionId) {
          streamingSessionRef.current = ""
          setIsStreaming(false)
          setStreamingAgentType(undefined)
        }
        if (!streamError) {
          try {
            if (currentSessionIdRef.current === sentSessionId) {
              setMessages(prev => {
                const updated = prev.map(m =>
                  m.id === assistantId ? { ...m, content: finalContent, isStreaming: false, statusText: undefined, ...(m.startedAt ? { endedAt: Date.now(), activity: closeSteps(m.activity ?? [], Date.now()) } : {}), pendingApproval } : m
                )
                safeSaveSession(sentSessionId, updated, sentAgentTarget)
                setSessions(listSessions())
                return updated
              })
            } else {
              // Viewing something else now — persist this thread's own
              // correct history directly, without touching what's on screen.
              const finalList = sentMessagesSnapshot.map(m =>
                m.id === assistantId ? { ...m, content: finalContent, isStreaming: false, statusText: undefined, ...(m.startedAt ? { endedAt: Date.now(), activity: closeSteps(m.activity ?? [], Date.now()) } : {}), pendingApproval } : m
              )
              safeSaveSession(sentSessionId, finalList, sentAgentTarget)
              setSessions(listSessions())
            }
          } catch (e) {
            if (e instanceof ChatStorageError) {
              addToast("error", "Chat history storage is full. Messages may not be saved.")
            }
          }
          // The turn may have parked an approval — wake the rail now instead
          // of letting it sit stale until its 60s poll.
          notifyApprovalsChanged()
        }
      }
      return
    }

    try {
      const user = getUser()
      const baseStream = streamConsoleResponse("/api/console/stream", {
        session_id: sentSessionId,
        organization_id: "default",
        user_id: user?.user_id ?? undefined,
        messages: allMessages,
        user_state: formatUserContextForAI(buildUserContextState()),
      }, { signal })
      const stream = typewriterStream(baseStream, signal)
      for await (const chunk of stream) {
        processEvent(chunk as any)
        if (chunk.type === "chunk" && chunk.content) {
          finalContent = chunk.content
          // Don't paint chunks into whatever thread happens to be open —
          // only the thread this stream actually belongs to.
          if (currentSessionIdRef.current === sentSessionId) {
            setMessages(p => p.map(m => m.id === assistantId ? { ...m, content: finalContent } : m))
          }
        } else if (chunk.type === "done") {
          const normalized = normalizeAssistantText(finalContent)
          const parsed = parseLLMResponse(normalized)
          finalContent = parsed.reply
          setFollowUpSuggestions(parsed.suggestions)
          setIsClarification(parsed.isClarification)
          console.log('[useChat] triggerClassification called with text:', text.slice(0, 100), '| parsed.reply:', parsed.reply.slice(0, 100))
          triggerClassification(text, parsed.reply)
        } else if (chunk.type === "error") {
          if (!chunk.upgradeRequired) addToast("error", chunk.error || "Something went wrong.")
          if (currentSessionIdRef.current === sentSessionId) {
            setMessages(p => p.filter(m => m.id !== assistantId))
          }
          streamError = true
          break
        }
      }
    } catch (error) {
      // User stop ends the generator silently (see streamConsoleResponse),
      // so reaching here with an aborted signal means: keep partial content,
      // persist normally below, no error toast, no placeholder removal.
      if (!signal.aborted) {
        addToast("error", "Something went wrong. Please try again.")
        if (currentSessionIdRef.current === sentSessionId) {
          setMessages(p => p.filter(m => m.id !== assistantId))
        }
        streamError = true
      } else if (currentSessionIdRef.current === sentSessionId) {
        setMessages(p => p.map(m => m.id === assistantId ? { ...m, isStreaming: false } : m))
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null
      if (streamingSessionRef.current === sentSessionId) {
        streamingSessionRef.current = ""
        setIsStreaming(false)
        setStreamingAgentType(undefined)
      }
      if (!streamError) {
        try {
          if (currentSessionIdRef.current === sentSessionId) {
            setMessages(prev => {
              const updated = prev.map(m =>
                m.id === assistantId
                  ? { ...m, content: finalContent, isStreaming: false }
                  : m
              )
              safeSaveSession(sentSessionId, updated, sentAgentTarget)
              setSessions(listSessions())
              return updated
            })
          } else {
            const finalList = sentMessagesSnapshot.map(m =>
              m.id === assistantId ? { ...m, content: finalContent, isStreaming: false } : m
            )
            safeSaveSession(sentSessionId, finalList, sentAgentTarget)
            setSessions(listSessions())
          }
        } catch (e) {
          if (e instanceof ChatStorageError) {
            addToast("error", "Chat history storage is full. Messages may not be saved.")
          }
        }
      }
    }
  }, [currentSessionId, agentTarget, addToast, processEvent, triggerClassification, clearAttachments, replyTo])

  // Room mode (Mission Control chat room): LobeHub-style group orchestration
  // in "sequential" mode. Mentioned agents answer one after another in
  // mention order, and each prompt carries (1) the room membership, (2) the
  // shared room transcript with author tags, and (3) the replies already
  // given this round — so "@Geno help @Teo" reaches Teo as a group message
  // where Geno has already spoken, not as a fresh 1:1 greeting. Pure
  // parallel fan-out could not do this: no agent ever saw the others.
  // Empty target list falls back to the direct console path.
  const handleSendRoom = useCallback(async (displayText: string, atts: Attachment[], agentTypes: string[], ledgerHint: string | null = null, intent: RoundIntent | null = null) => {
    const targets = [...new Set(agentTypes)]
    if (targets.length === 0) {
      return handleSend(displayText, atts)
    }
    if (!displayText.trim() && atts.length === 0) return

    const activeReplyTo = replyTo
    setReplyTo(null)

    const imageAtts = atts.filter(a => a.content?.startsWith('data:image/'))
    const textAtts = atts.filter(a => a.content && !a.content.startsWith('data:image/'))
    const attachmentText = [
      ...textAtts.map(a => `[Attached file: ${a.filename}]\n${a.content}`),
      ...imageAtts.map(a => `[Attached image: ${a.filename} — image preview shown above]`),
    ].join('\n\n')
    const displayContent = attachmentText ? `${displayText}\n\n${attachmentText}` : displayText
    // Same split as handleSend: peer agents get the explicit quote pointer,
    // the bubble and shared transcript stay on the clean display text.
    let userText = withReplyContext(displayContent, activeReplyTo)

    // Shared transcript, oldest-first — author-tagged like LobeHub's
    // <author_name> history markers. Placeholders carry no content yet.
    const history: RoomHistoryEntry[] = messagesRef.current
      .filter(m => !m.isStreaming && m.content.trim())
      .slice(-12)
      .map(m => ({
        author: m.role === "user" ? "User" : (m.agentName ?? (m.agentType ? agentNameOf(m.agentType) : "Aivory")),
        text: m.content,
      }))

    // Admission order for this round: named agents, then the floor holder, then role match.
    const floorAgent = [...messagesRef.current].reverse().find(m => m.role === 'assistant' && m.agentType)?.agentType ?? null
    const ranks = rankTargets({ text: displayText, targets, candidates: roomMembersRef.current, floor: floorAgent })

    const ts = Date.now()
    const userMsg: Message = { id: `${ts}-room-user`, role: "user", content: displayText, attachments: atts.length > 0 ? atts : undefined, replyPreview: activeReplyTo ?? undefined }
    // One turn per bubble. The human's @mentions seed the queue (depth 0); a reply that
    // @mentions a teammate appends a turn for them (ADR-020 handoff), so the teammate
    // answers in its own bubble. Results are keyed by turn id, not agent type, because
    // an agent can speak twice in one chain.
    type RoomTurn = { id: string; agent: string; depth: number; handoff: { from: string; text: string; hop: number } | null }
    const turns: RoomTurn[] = targets.map((t, i) => ({ id: `${ts}-room-${t}-${i}`, agent: t, depth: 0, handoff: null }))
    // Sequential rounds: later speakers wait for the one before them, and say so.
    // Parallel when a roll call, or one plain question to several agents with no
    // dependency between their answers (lib/roomRound.isIndependentRound).
    const parallel = roundRunsInParallel(
      intent,
      isIndependentRound({
        text: displayText,
        targets,
        candidates: roomMembersRef.current,
        quoted: activeReplyTo ? { role: activeReplyTo.role, agentName: activeReplyTo.agentName } : null,
        awaitingApproval: targets.some(t => agentAwaitingApproval(messagesRef.current, t)),
      }),
    )
    const placeholderFor = (turn: RoomTurn, waitingFor?: string): Message => ({
      id: turn.id,
      role: "assistant",
      content: "",
      isStreaming: true,
      agentType: turn.agent,
      agentName: agentNameOf(turn.agent),
      ...(waitingFor ? { statusText: `${agentNameOf(turn.agent)} is waiting for ${waitingFor}...` } : {}),
    })
    const initialTurnCount = turns.length
    const placeholders: Message[] = turns.map((t, i) => placeholderFor(t, !parallel && i > 0 ? agentNameOf(turns[i - 1].agent) : undefined)) // grows when a teammate is handed work
    const baseMessages = [...messagesRef.current]
    const sentSessionId = currentSessionId

    // Copy: `placeholders` grows later (handoffs) and a React updater may run after that.
    const initialPlaceholders = [...placeholders]
    setMessages(p => [...p, userMsg, ...initialPlaceholders])
    clearAttachments()
    streamingSessionRef.current = sentSessionId
    setIsStreaming(true)
    setStreamingAgentType(targets[0] ?? null)
    const controller = new AbortController()
    abortRef.current = controller
    const signal = controller.signal

    // The agents are text-only: describe attached images with a vision model and
    // hand them that text instead of the "[Attached image]" placeholder. A user
    // stop during this makes every runTurn return early (signal.aborted).
    if (imageAtts.length > 0) {
      try {
        const blocks = await imageTextBlocks(imageAtts, displayText, signal)
        const agentAttachmentText = [...textAtts.map(a => `[Attached file: ${a.filename}]\n${a.content}`), ...blocks].join('\n\n')
        userText = withReplyContext(`${displayText}\n\n${agentAttachmentText}`, activeReplyTo)
      } catch { /* aborted */ }
    }

    // Sequential by default: each speaker sees this round's earlier replies.
    // A roll call runs every turn at once (lib/roomRound): each agent answers
    // for itself, so waiting on the others only added their time to its own.
    // A failure drops that bubble but never blocks the rest of the round. A
    // user stop breaks the chain: answered bubbles stay, unanswered ones are
    // dropped by the merge below, no error toast.
    const roundReplies: RoomHistoryEntry[] = []
    const outcomes = new Map<string, { reply: string; pendingApproval: ConsolePendingApproval | null }>()
    // Turn ids in the order their replies arrived: bubbles are laid out by this, not by roster
    // order, so whoever answers first reads first and slow agents stay below as "working".
    const arrived: string[] = []
    const inArrivalOrder = (list: Message[]): Message[] =>
      orderByArrival(list, new Set(placeholders.map(ph => ph.id)), arrived)
    // Close the activity panel of a bubble that had one running ("Selesai dalam …").
    const finishedActivity = (m: Message): Partial<Message> =>
      m.startedAt && m.endedAt === undefined ? { endedAt: Date.now(), activity: closeSteps(m.activity ?? [], Date.now()) } : {}
    const runTurn = async (turn: RoomTurn, qi: number): Promise<void> => {
      const t = turn.agent
      if (signal.aborted) return
      const me = candidateOf(t) ?? { type: t, name: agentNameOf(t), title: t, channels: [] as string[] }
      const peers = [...new Set(turns.map(x => x.agent))].filter(x => x !== t).map(x => candidateOf(x) ?? { type: x, name: agentNameOf(x), title: x, channels: [] as string[] })
      const wrapped = buildRoomPayload({ me, peers, userText, history, roundReplies, ledgerHint, members: roomMembersRef.current, intent, handoff: turn.handoff, simultaneous: parallel && !turn.handoff && intent !== 'rollcall' })
      // A short "Ya"/"Batal" to an agent that is waiting on an approval must reach the
      // backend as-is: wrapped in the room context it is no longer recognised as an answer.
      const payload = roomTurnText({
        rawText: displayText,
        wrapped,
        awaitingApproval: !turn.handoff && atts.length === 0 && agentAwaitingApproval(messagesRef.current, t),
      })
      const paint = (patch: (m: Message) => Partial<Message>) => {
        if (currentSessionIdRef.current === sentSessionId) {
          setMessages(p => p.map(m => m.id === turn.id ? { ...m, ...patch(m) } : m))
        }
      }
      // Every agent call goes through the shared governor (lib/callGovernor): the agent the user
      // named or who holds the floor is admitted first, the limit backs off on a rate limit, and
      // a waiting agent says so instead of showing a spinner that looks like work. A teammate
      // handed work (rank -1) and a retry jump the line: both are already mid-conversation.
      const rank = turn.handoff ? -1 : (ranks[t] ?? 0)
      const governor = governorRef.current
      let slot: Slot
      try {
        slot = await governor.acquire(rank, {
          signal,
          onPosition: pos => paint(m => (m.startedAt ? {} : { statusText: `${me.name} is waiting for a free slot (#${pos})...` })),
        })
      } catch {
        return // stopped while waiting
      }
      // Timer starts when this agent's turn really begins (not while it waits for a slot).
      paint(() => ({ startedAt: Date.now(), activity: [], statusText: undefined }))
      try {
        const callAgent = () => sendAgentMessage(
          t as TelegramAgentType,
          payload,
          sentSessionId,
          signal,
          teamIdRef.current,
          replySoFar => paint(() => ({ content: replySoFar, statusText: undefined })),
          tool => paint(m => ({
            statusText: tool.status === 'running' ? toolStatusLabel(tool.name) : m.statusText,
            activity: applyToolEvent(m.activity ?? [], tool, Date.now()),
          })),
        )
        let result: Awaited<ReturnType<typeof callAgent>>
        for (let attempt = 0; ; attempt++) {
          try {
            result = await callAgent()
            slot.release('ok')
            break
          } catch (err) {
            const kind = classifyFailure(err)
            slot.release(kind === 'rate_limited' ? 'rate_limited' : 'error')
            if (kind === 'fatal' || attempt >= MAX_CALL_RETRIES || signal.aborted) throw err
            const wait = backoffMs(attempt + 1)
            paint(() => ({ statusText: `${me.name} is busy, retrying in ${Math.ceil(wait / 1000)}s...` }))
            await new Promise<void>(resolve => {
              const timer = setTimeout(resolve, wait)
              signal.addEventListener('abort', () => { clearTimeout(timer); resolve() }, { once: true })
            })
            if (signal.aborted) throw err
            slot = await governor.acquire(-1, { signal })
            paint(() => ({ statusText: undefined }))
          }
        }
        // Backend reply is unvalidated (Cerveau may return null/a non-string
        // on odd turns) — a non-string here used to flow into ChatMessage and
        // throw during render, killing the whole page. Treat it as a failed
        // turn instead: toast + drop the bubble, keep the round going.
        if (typeof result.reply !== "string" || !result.reply.trim()) {
          throw new Error("empty reply")
        }
        outcomes.set(turn.id, { reply: result.reply, pendingApproval: result.pendingApproval ?? null })
        roundReplies.push({ author: me.name, text: result.reply })
        arrived.push(turn.id)
        // Paint progressively — the room feels alive while later agents
        // are still thinking, instead of going quiet for the whole chain.
        // NOTE: read `outcomes` directly. Spreading a Map ({...outcomes})
        // yields a plain object without .get — that TypeError fired inside
        // the updater on the first reply and unmounted the page (the ~5s
        // crash). Never spread a Map for this.
        if (currentSessionIdRef.current === sentSessionId) {
          setMessages(p => inArrivalOrder(p.map(m => {
            if (m.id !== turn.id) return m
            const o = outcomes.get(turn.id)
            return o ? { ...m, content: o.reply, isStreaming: false, statusText: undefined, ...finishedActivity(m), pendingApproval: o.pendingApproval } : m
          })))
        }
        // ADR-020: an @mention in this reply hands work to a teammate, who answers in
        // their own bubble. A parked approval ends this branch; depth, total turns and
        // turns per agent are capped (lib/agentHandoff).
        // Roll call never hands off; an independent parallel round may, and its handoff turns
        // then run one after another once the parallel turns have settled.
        if (intent !== 'rollcall' && !result.pendingApproval) {
          const usedPerAgent: Record<string, number> = {}
          for (const x of turns) usedPerAgent[x.agent] = (usedPerAgent[x.agent] ?? 0) + 1
          const next = planHandoffs(result.reply, roomMembersRef.current, t, {
            depth: turn.depth,
            usedPerAgent,
            usedTotal: turns.length,
            // A big round (@all to ten agents) already uses more turns than the default chain cap.
            maxTotal: Math.max(HANDOFF_MAX_TURNS, initialTurnCount + HANDOFF_MAX_EXTRA_TURNS),
            // Turns that have not answered yet (running, waiting for a slot, or behind us). In a
            // parallel round the turns after us in the array are mostly already running or done, so
            // "later in the array" is the wrong test; an agent that has already answered CAN be handed more.
            queued: turns.filter(x => x.id !== turn.id && !outcomes.has(x.id)).map(x => x.agent),
            // "lapor ke Aira": the human's own turns only, and never someone already answering this round.
            implied: turn.depth === 0 && !turn.handoff
              ? extractReportTargets(displayText, roomMembersRef.current, t).filter(x => !turns.some(y => y.agent === x))
              : [],
          })
          for (const agent of next) {
            const handed: RoomTurn = {
              id: `${ts}-room-${agent}-h${turns.length}`,
              agent,
              depth: turn.depth + 1,
              handoff: { from: me.name, text: result.reply, hop: turn.depth + 1 },
            }
            turns.push(handed)
            const ph = placeholderFor(handed, me.name)
            placeholders.push(ph)
            if (currentSessionIdRef.current === sentSessionId) setMessages(p => [...p, ph])
          }
        }
        if (!parallel || qi >= initialTurnCount) setStreamingAgentType(turns[qi + 1]?.agent ?? undefined)
      } catch {
        // Stopped turns break the chain quietly; failures toast per agent.
        if (signal.aborted) return
        addToast("error", `${me.name} is unavailable right now.`)
      }
    }
    await runRoundTurns(turns, parallel, runTurn, signal, parallel && intent !== 'rollcall' ? MAX_PARALLEL_TURNS : undefined)

    // Pure merge: successes fill their bubble, failures drop theirs.
    const applyRoomResults = (list: Message[]): Message[] =>
      list.flatMap(m => {
        if (!placeholders.some(ph => ph.id === m.id)) return [m]
        const o = outcomes.get(m.id)
        if (o) return [{ ...m, content: o.reply, isStreaming: false, statusText: undefined, ...finishedActivity(m), pendingApproval: o.pendingApproval }]
        return []
      })

    try {
      if (currentSessionIdRef.current === sentSessionId) {
        setMessages(prev => {
          const updated = inArrivalOrder(applyRoomResults(prev))
          safeSaveSession(sentSessionId, updated, agentTarget)
          setSessions(listSessions())
          return updated
        })
      } else {
        const finalList = inArrivalOrder(applyRoomResults([...baseMessages, userMsg, ...placeholders]))
        safeSaveSession(sentSessionId, finalList, agentTarget)
        setSessions(listSessions())
      }
    } catch (e) {
      if (e instanceof ChatStorageError) {
        addToast("error", "Chat history storage is full. Messages may not be saved.")
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null
      if (streamingSessionRef.current === sentSessionId) {
        streamingSessionRef.current = ""
        setIsStreaming(false)
        setStreamingAgentType(undefined)
      }
      // Room turns can park approvals too — same rail wake-up as direct turns.
      notifyApprovalsChanged()
    }
  }, [currentSessionId, agentTarget, handleSend, addToast, clearAttachments, replyTo])

  // Approval from the chat bubble itself (the card under the agent's message).
  // The conversational path still works — replying "Ya"/"Batal" is resolved
  // server-side — and the rail still lists the same approval; all three hit
  // the same resolve endpoint, so whichever the user uses first wins and the
  // others report "already decided". The backend's reply to an approval (the
  // resumed turn) is appended as a normal assistant message.
  const decideApproval = useCallback(async (messageId: string, decision: 'approve' | 'deny') => {
    const target = messages.find(m => m.id === messageId)
    if (!target?.pendingApproval || target.approvalBusy || target.approvalOutcome) return
    const sessionId = currentSessionIdRef.current
    const agent = target.agentType ?? agentTarget
    const patch = (fields: Partial<Message>, extra: Message[] = []) =>
      setMessages(prev => {
        const updated = [...prev.map(m => (m.id === messageId ? { ...m, ...fields } : m)), ...extra]
        safeSaveSession(sessionId, updated, agent)
        return updated
      })
    patch({ approvalBusy: true, approvalError: null })
    try {
      const result = await resolveApproval({ id: target.pendingApproval.id, _agent_type: agent ?? undefined }, decision)
      const reply = decision === 'approve' && result.reply ? result.reply.trim() : ''
      patch(
        { approvalBusy: false, approvalOutcome: decision === 'approve' ? 'approved' : 'denied' },
        reply ? [{ id: `${messageId}-resumed`, role: 'assistant', content: reply, agentType: target.agentType, agentName: target.agentName }] : [],
      )
      notifyApprovalsChanged()
    } catch (err) {
      const gone = err instanceof ApprovalResolveError && (err.status === 404 || err.status === 409)
      if (gone) notifyApprovalsChanged()
      patch({
        approvalBusy: false,
        approvalError: gone
          ? 'This was already decided somewhere else (the notification panel or a reply).'
          : "Couldn't send your decision. Try again.",
      })
    }
  }, [messages, agentTarget])

  const inRoom = roomSessionId !== null && currentSessionId === roomSessionId

  const handleNewChat = useCallback(() => {
    if (messages.length > 0) {
      session.save(currentSessionId, messages, agentTarget)
    }
    clearSession()
    const sid = generateSessionId()
    saveSession(sid)
    // New chat inside the Room starts a fresh Room thread, not a Direct one.
    if (inRoom) {
      saveRoomSessionId(sid)
      setRoomSessionId(sid)
    }
    setCurrentSessionId(sid)
    setMessages([])
    clearAttachments()
    resetAgentic()
    setSessions(listSessions())
  }, [currentSessionId, messages, session, agentTarget, inRoom, resetAgentic, clearAttachments])

  // A fresh Direct thread even when called from inside the Room. handleNewChat
  // deliberately keeps the Room's "new chat" in the Room, so an agent clicked
  // in the column with no thread of its own used to open yet another Room
  // thread and leave the user stuck in the group.
  const startDirectChat = useCallback(() => {
    if (messages.length > 0) {
      session.save(currentSessionId, messages, agentTarget)
    }
    clearSession()
    const sid = generateSessionId()
    saveSession(sid)
    setCurrentSessionId(sid)
    setMessages([])
    clearAttachments()
    resetAgentic()
    setSessions(listSessions())
  }, [currentSessionId, messages, session, agentTarget, resetAgentic, clearAttachments])

  // Open the Room: its own thread, separate from Direct. Nothing is mentioned yet, so a
  // plain message goes to Aivory and @Agent calls a teammate in.
  const enterRoom = useCallback(() => {
    if (inRoom) return
    if (messages.length > 0) {
      session.save(currentSessionId, messages, agentTarget)
    }
    directPointerRef.current = { sid: currentSessionId, agent: agentTarget }
    const rsid = roomSessionId ?? generateSessionId()
    if (rsid !== roomSessionId) {
      saveRoomSessionId(rsid)
      setRoomSessionId(rsid)
    }
    saveSession(rsid)
    setMessages(session.load(rsid))
    setCurrentSessionId(rsid)
    setAgentTarget(null)
    clearAttachments()
    resetAgentic()
    setSessions(listSessions())
  }, [inRoom, messages, session, currentSessionId, agentTarget, roomSessionId, setAgentTarget, clearAttachments, resetAgentic])

  // Back to Direct: the thread (and agent) that was open before the Room, or the most
  // recent other thread, or a fresh one after a reload with nothing to go back to.
  const leaveRoom = useCallback(() => {
    if (!inRoom) return
    if (messages.length > 0) {
      session.save(currentSessionId, messages, null)
    }
    const all = listSessions()
    const back = directPointerRef.current
    const target =
      back && back.sid !== roomSessionId
        ? back
        : all.find(s => s.id !== roomSessionId)
          ? { sid: all.find(s => s.id !== roomSessionId)!.id, agent: all.find(s => s.id !== roomSessionId)!.agentType ?? null }
          : null
    const sid = target?.sid ?? generateSessionId()
    saveSession(sid)
    setMessages(target ? session.load(sid) : [])
    setCurrentSessionId(sid)
    setAgentTarget(target ? target.agent : null)
    clearAttachments()
    resetAgentic()
    setSessions(listSessions())
  }, [inRoom, messages, session, currentSessionId, roomSessionId, setAgentTarget, clearAttachments, resetAgentic])

  const switchSession = useCallback((targetSessionId: string) => {
    if (targetSessionId === currentSessionId) return
    if (messages.length > 0) {
      session.save(currentSessionId, messages, agentTarget)
    }
    const loaded = session.load(targetSessionId)
    const targetType = session.getAgentType(targetSessionId)
    // The open thread is what the app comes back to after a restart. Without this the pointer
    // stayed on whichever thread was created last (usually an empty General one).
    saveSession(targetSessionId)
    setMessages(loaded)
    setCurrentSessionId(targetSessionId)
    if (isRoomThread({ id: targetSessionId, agentType: targetType, messages: loaded }, roomSessionId)) {
      // Opening a group thread (even an old one) puts the user in the Room;
      // otherwise a multi-agent thread rendered as "Direct".
      if (!inRoom) directPointerRef.current = { sid: currentSessionId, agent: agentTarget }
      if (targetSessionId !== roomSessionId) {
        saveRoomSessionId(targetSessionId)
        setRoomSessionId(targetSessionId)
      }
      setAgentTarget(null)
    } else {
      // A thread keeps the agent it was started under — restore it so the
      // next message doesn't silently go to whatever was selected before.
      setAgentTarget(targetType)
    }
    setSessions(listSessions())
  }, [currentSessionId, messages, session, agentTarget, setAgentTarget, roomSessionId, inRoom])

  // Deletes a thread outright. If it's the one currently open, start a
  // fresh empty thread under the same agent rather than leaving the view
  // pointed at a session that no longer exists.
  const deleteThread = useCallback((sessionId: string) => {
    deleteSession(sessionId)
    void pushConversationDelete(sessionId)
    if (sessionId === currentSessionId) {
      clearSession()
      const sid = generateSessionId()
      saveSession(sid)
      setCurrentSessionId(sid)
      setMessages([])
      resetAgentic()
    }
    setSessions(listSessions())
  }, [currentSessionId, resetAgentic])

  // Threads nested under every agent that held them — one entry per
  // agentType, 'null' (Aivory Console) included. A Room thread never carries
  // a session-level agentType (it's multi-agent, see PersistedSession), so
  // clicking a room member's avatar would otherwise find nothing and start a
  // disconnected new thread — index it under each agentType its bubbles
  // actually carry too, not just the session-level stamp. Sessions are
  // already updatedAt-desc from listSessions(), so each group stays
  // most-recent-first too.
  const sessionsByAgent = sessions.reduce<Record<string, ChatSession[]>>((acc, s) => {
    // A group thread is not the Console's: it is listed only under the agents
    // that spoke in it.
    const keys = new Set<string>(isRoomThread(s, roomSessionId) ? [] : [s.agentType ?? 'null'])
    for (const m of s.messages) {
      if (m.agentType) keys.add(m.agentType)
    }
    for (const key of keys) {
      (acc[key] ??= []).push(s)
    }
    return acc
  }, {})

  return {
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
    leaveRoom,
    switchSession,
    deleteThread,
    replyTo,
    setReplyTo,
    decideApproval,
  }
}
