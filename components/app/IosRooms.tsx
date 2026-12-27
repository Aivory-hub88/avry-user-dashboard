"use client"

/**
 * Rooms, the fourth tab of the iOS app. Follows desktop/aivory-ios-design (Rooms.html): a header
 * with search, a strip of rooms (name, unread dot, New), and the chosen room's conversation with
 * a "Message <room>" composer. Reads the same endpoints as the web room (`/api/workspace/...`).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { createPortal } from "react-dom"
import { useRouter } from "next/navigation"
import { AgentAvatar } from "@/components/office/AgentAvatar"
import { Initials, Screen, Tile } from "@/components/app/iosUi"
import IosRoomMembers, { type RoomMembers } from "@/components/app/IosRoomMembers"
import NewRoomDialog from "@/components/workspace/NewRoomDialog"
import { useSay } from "@/hooks/useSay"
import ErrorNote from "@/components/shared/ErrorNote"
import { readCached, writeCached } from "@/lib/swrCache"
import { useOpenAtBottom } from "@/hooks/useOpenAtBottom"
import { useDiscussionResource } from "@/hooks/useDiscussionResource"
import { AGENT_ROSTER } from "@/lib/agentRoster"
import { collabAuthHeaders } from "@/lib/collabClient"
import { authedFetch } from "@/lib/deployAuth"
import { displayBody, openTaskRows, personName, tokenizeMentions, type RoomAgent, type TimelineMessage } from "@/lib/roomChat"
import { teamsApi, type TeamSummary } from "@/lib/requestsClient"
import { agentDisplayName, type SpaceAgentTask } from "@/lib/spaceAgent"

type Room = { id: string; title: string; teamName: string; waiting: number }
type Pending = { id: string; body: string; failed: boolean }

const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })

/** The text with @mentions in the accent colour. */
function Body({ text }: { text: string }) {
  const parts = displayBody(text).split(/(@\w+)/g)
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith("@") ? (
          <span key={i} className="font-bold text-[#9cc7d6]">
            {p}
          </span>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  )
}

function Conversation({ room }: { room: Room }) {
  const say = useSay()
  const timeline = useDiscussionResource<{ messages: TimelineMessage[]; tasks: SpaceAgentTask[] }>(`/api/workspace/${room.id}/timeline`, { cache: true })
  const [members, setMembers] = useState<RoomMembers | null>(null)
  const [membersFailed, setMembersFailed] = useState(false)
  const [showMembers, setShowMembers] = useState(false)
  const [draft, setDraft] = useState("")
  const [pending, setPending] = useState<Pending[]>([])
  const [error, setError] = useState<string | null>(null)
  const threadRef = useRef<HTMLDivElement>(null)

  const loadMembers = useCallback(async () => {
    setMembersFailed(false)
    try {
      const r = await fetch(`/api/workspace/${room.id}/members`, { headers: collabAuthHeaders(), cache: "no-store" })
      if (!r.ok) throw new Error(String(r.status))
      setMembers(await r.json())
    } catch {
      // A list that is already there stays; the sheet says so only when it has nothing to show.
      setMembersFailed(true)
    }
  }, [room.id])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount, result lands in state
    void loadMembers()
  }, [loadMembers])

  const messages = useMemo(() => (timeline.data?.messages ?? []).filter((m) => !m.deletedAt), [timeline.data])
  const tasks = useMemo(() => openTaskRows(timeline.data?.tasks ?? [], messages), [timeline.data, messages])
  const agents: RoomAgent[] = useMemo(() => {
    const types = new Set((members?.agents ?? []).map((a) => a.type))
    for (const m of messages) if (m.author.actingMode === "agent" && m.author.agentType) types.add(m.author.agentType)
    return AGENT_ROSTER.filter((a) => types.has(a.type)).map((a) => ({ type: a.type, name: a.name }))
  }, [members, messages])

  // Same rule as the Console: a room opens on its newest message and follows new ones until the reader scrolls up.
  const { resume: followNewest } = useOpenAtBottom(threadRef, room.id)

  const post = useCallback(
    async (p: Pending) => {
      // A retry goes back to "sending", so a second tap cannot post the message twice.
      setError(null)
      setPending((cur) => cur.map((x) => (x.id === p.id ? { ...x, failed: false } : x)))
      try {
        const r = await fetch(`/api/workspace/${room.id}/messages`, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...collabAuthHeaders() },
          body: JSON.stringify({ body: p.body }),
        })
        if (!r.ok) throw new Error(String(r.status))
        setPending((cur) => cur.filter((x) => x.id !== p.id))
        await timeline.refresh()
      } catch {
        setPending((cur) => cur.map((x) => (x.id === p.id ? { ...x, failed: true } : x)))
        setError(say("That message wasn’t sent. Tap it to try again.", "Pesan itu belum terkirim. Ketuk pesannya untuk mencoba lagi."))
      }
    },
    [room.id, timeline, say],
  )

  const send = () => {
    const raw = draft.trim()
    if (!raw) return
    const p: Pending = { id: `p-${Date.now()}`, body: tokenizeMentions(raw, agents), failed: false }
    setDraft("")
    setPending((cur) => [...cur, p])
    followNewest()
    void post(p)
  }

  const headcount = members ? 1 + members.users.length + members.agents.length + members.team.filter((p) => p.id !== members.owner?.id && !members.users.some((u) => u.id === p.id)).length : 0

  return (
    <>
      <div className="flex items-center justify-between px-4 pb-1">
        <span className="truncate text-[15px] font-bold text-[#f3f5f5]">{room.title}</span>
        <button type="button" onClick={() => setShowMembers(true)} className="h-11 shrink-0 rounded-full px-3 text-[13px] font-bold text-[#9aabb1] active:opacity-60">
          {members ? say(`${headcount} member${headcount === 1 ? "" : "s"}`, `${headcount} anggota`) : say("Members", "Anggota")}
        </button>
      </div>
      <div ref={threadRef} className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto px-4 pb-3">
        {/* Pushes a short thread down to the composer. Not justify-end: that puts older messages out of reach of scrolling. */}
        <div aria-hidden="true" className="mt-auto" />
        {timeline.error && !timeline.data ? (
          <Screen title={say("Can’t load this workspace", "Workspace ini belum bisa dimuat")} text={say("Check your connection and try again.", "Periksa koneksi Anda, lalu coba lagi.")} action={{ label: say("Try again", "Coba lagi"), run: () => void timeline.refresh() }} />
        ) : messages.length === 0 && pending.length === 0 && !timeline.loading ? (
          <p className="pb-4 text-center text-[15px] text-[#9aabb1]">{say("No messages yet. Say something, or @ an agent.", "Belum ada pesan. Tulis sesuatu, atau panggil agen dengan @.")}</p>
        ) : null}
        {messages.map((m) => {
          const agent = m.author.actingMode === "agent" && m.author.agentType
          const name = agent ? agentDisplayName(m.author.agentType as string) : personName(m.authorName)
          return (
            <div key={m.id} className="flex gap-2.5">
              {agent ? <AgentAvatar type={m.author.agentType as string} size={32} /> : <Initials name={name} />}
              <div className="min-w-0 flex-1">
                <div className="text-xs">
                  <span className="font-bold text-[#f3f5f5]">{name}</span> <span className="text-[#9aabb1]">{clock(m.createdAt)}</span>
                </div>
                <div className="whitespace-pre-wrap break-words text-[15px] leading-[1.6] text-[#f3f5f5]">
                  <Body text={m.body} />
                </div>
              </div>
            </div>
          )
        })}
        {pending.map((p) => (
          <button key={p.id} type="button" onClick={() => p.failed && void post(p)} className="flex gap-2.5 text-left" style={{ opacity: p.failed ? 1 : 0.6 }}>
            <Initials name={say("You", "Anda")} />
            <div className="min-w-0 flex-1">
              <div className="text-xs">
                <span className="font-bold text-[#f3f5f5]">{say("You", "Anda")}</span> <span className="text-[#9aabb1]">{p.failed ? say("not sent", "belum terkirim") : say("sending", "mengirim")}</span>
              </div>
              <div className="whitespace-pre-wrap break-words text-[15px] leading-[1.6] text-[#f3f5f5]">
                <Body text={p.body} />
              </div>
            </div>
          </button>
        ))}
        {tasks.map((t) => (
          <div key={t.task.id} className="ml-[42px] text-[13px] text-[#9aabb1]">
            {t.kind === "thinking" ? (
              say(`${agentDisplayName(t.task.agentType)} is working…`, `${agentDisplayName(t.task.agentType)} sedang bekerja…`)
            ) : t.kind === "approval" ? (
              <Link href="/inbox" className="text-[#f3f5f5]" style={{ textDecoration: "none" }}>
                {say(`${agentDisplayName(t.task.agentType)} is waiting for your approval. Open Inbox`, `${agentDisplayName(t.task.agentType)} menunggu persetujuan Anda. Buka Inbox`)}
              </Link>
            ) : (
              say(`${agentDisplayName(t.task.agentType)} couldn’t finish this.`, `${agentDisplayName(t.task.agentType)} tidak bisa menyelesaikan ini.`)
            )}
          </div>
        ))}
      </div>
      <div data-ios-composer-wrap className="px-4 pb-3">
        {error && <ErrorNote className="mb-2">{error}</ErrorNote>}
        <div data-ios-composer className="ios-glass flex items-center gap-1.5 rounded-full border border-[rgb(214_234_240/0.09)] bg-[#141b1e] p-1.5 pl-4">
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && send()}
            aria-label={say(`Message ${room.title}`, `Pesan ke ${room.title}`)}
            placeholder={say(`Message ${room.title}`, `Pesan ke ${room.title}`)}
            enterKeyHint="send"
            className="min-w-0 flex-1 border-0 bg-transparent py-1 text-[16px] text-[#f3f5f5] outline-none placeholder:text-[#9aabb1]"
          />
          <button
            type="button"
            data-ios-composer-send
            aria-label={say("Send", "Kirim")}
            onClick={send}
            disabled={!draft.trim()}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[rgb(214_234_240/0.08)] text-[#f3f5f5] active:scale-[0.97] disabled:opacity-40"
          >
            <svg width="19" height="19" viewBox="0 0 24 24" aria-hidden="true">
              <path fill="none" stroke="currentColor" strokeWidth="2.400" strokeLinecap="round" strokeLinejoin="round" d="M12 19V5M5.500 11.500L12 5l6.500 6.500" />
            </svg>
          </button>
        </div>
      </div>
      {showMembers && <IosRoomMembers roomId={room.id} roomTitle={room.title} members={members} failed={membersFailed} onRetry={() => void loadMembers()} onClose={() => setShowMembers(false)} onChanged={() => void loadMembers()} />}
    </>
  )
}

export default function IosRooms() {
  const say = useSay()
  const router = useRouter()
  // Drawn from the last list at once, then reconciled: nothing appears or moves when the fetch lands.
  const [rooms, setRooms] = useState<Room[] | null>(() => readCached<Room[]>("ios-rooms"))
  const [failed, setFailed] = useState(false)
  const [pick, setPick] = useState<string | null>(null)
  const [teams, setTeams] = useState<TeamSummary[]>([])
  const [creating, setCreating] = useState(false)
  const [searching, setSearching] = useState(false)
  const [q, setQ] = useState("")

  const load = useCallback(async () => {
    try {
      const r = await authedFetch("/api/workspace/rooms", { cache: "no-store" })
      if (!r.ok) throw new Error(String(r.status))
      const next = ((await r.json()) as { rooms: Room[] }).rooms
      writeCached("ios-rooms", next)
      setRooms(next)
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount, result lands in state
    void load()
  }, [load])

  const shown = useMemo(() => (rooms ?? []).filter((r) => !q.trim() || r.title.toLowerCase().includes(q.trim().toLowerCase())), [rooms, q])
  const current = (rooms ?? []).find((r) => r.id === pick) ?? shown[0] ?? null

  const openNew = async () => {
    try {
      setTeams(await teamsApi.list())
    } catch {
      setTeams([])
    }
    setCreating(true)
  }

  return (
    <div data-rooms-root className="mx-auto flex min-h-0 w-full max-w-[640px] flex-1 flex-col">
      <header className="ios-header" data-ios-screen>
        <div className="ios-header__title">
          <span className="ios-header__tile" aria-hidden="true">
            <svg width="19" height="19" viewBox="0 0 24 24">
              <rect fill="currentColor" fillOpacity=".45" x="3" y="3" width="8" height="8" rx="2.500" />
              <rect fill="currentColor" x="13" y="3" width="8" height="8" rx="2.500" />
              <rect fill="currentColor" x="3" y="13" width="8" height="8" rx="2.500" />
              <rect fill="currentColor" fillOpacity=".45" x="13" y="13" width="8" height="8" rx="2.500" />
            </svg>
          </span>
          <h1>Workspace</h1>
        </div>
        <div className="ios-header__actions">
          <button type="button" aria-label={say("Search workspaces", "Cari workspace")} onClick={() => { setSearching((s) => !s); setQ("") }} className="ios-header__btn">
            <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="11" cy="11" r="6.500" fill="none" stroke="currentColor" strokeWidth="2.200" />
              <path d="M16 16l4.500 4.500" fill="none" stroke="currentColor" strokeWidth="2.200" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      </header>
      {searching && (
        <div className="mx-4 mb-2">
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={say("Search workspaces", "Cari workspace")}
            aria-label={say("Search workspaces", "Cari workspace")}
            className="h-11 w-full rounded-full border border-[rgb(214_234_240/0.09)] bg-[#141b1e] px-5 text-[15px] text-[#f3f5f5] outline-none placeholder:text-[#9aabb1]"
          />
        </div>
      )}
      {failed && !rooms ? (
        <Screen title={say("Can’t load your workspaces", "Workspace Anda belum bisa dimuat")} text={say("Your workspaces are safe. Check your connection and try again.", "Workspace Anda aman. Periksa koneksi Anda, lalu coba lagi.")} action={{ label: say("Try again", "Coba lagi"), run: () => void load() }} />
      ) : rooms ? (
        <>
          <div className="mb-1.5 flex gap-1 overflow-x-auto border-b border-[rgb(214_234_240/0.09)] px-2.5 pb-2" role="tablist" aria-label="Workspaces">
            {shown.map((r) => {
              const on = current?.id === r.id
              return (
                <button key={r.id} type="button" role="tab" aria-selected={on} onClick={() => setPick(r.id)} className="flex w-[66px] shrink-0 flex-col items-center gap-1.5 pt-1">
                  <span className="relative">
                    <Tile id={r.id} size={42}>
                      <span className="text-[17px] font-bold">{r.title.trim().charAt(0).toUpperCase()}</span>
                    </Tile>
                    {r.waiting > 0 && (
                      <span className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#c4562a] px-1 text-[11px] font-bold text-white">{r.waiting > 9 ? "9+" : r.waiting}</span>
                    )}
                  </span>
                  <span className="w-full truncate text-center text-[11px]" style={{ fontWeight: on ? 700 : 500, color: on ? "#f3f5f5" : "#9aabb1" }}>{r.title}</span>
                  <span aria-hidden="true" className="h-1 w-1 rounded-full" style={{ background: on ? "#f3f5f5" : "transparent" }} />
                </button>
              )
            })}
            <button type="button" aria-label={say("New workspace", "Workspace baru")} onClick={() => void openNew()} className="flex w-[66px] shrink-0 flex-col items-center gap-1.5 pt-1 text-[#9aabb1]">
              <span className="flex h-[42px] w-[42px] items-center justify-center rounded-[32%] border border-[rgb(214_234_240/0.09)] bg-[rgb(214_234_240/0.05)]">
                <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
                  <path fill="none" stroke="currentColor" strokeWidth="2.400" strokeLinecap="round" d="M12 5.500v13M5.500 12h13" />
                </svg>
              </span>
              <span className="text-[11px]">{say("New", "Baru")}</span>
            </button>
          </div>
          {current ? (
            <Conversation key={current.id} room={current} />
          ) : (
            <Screen title={q ? say("No matches", "Tidak ada yang cocok") : say("No workspaces yet", "Belum ada workspace")} text={q ? say("No workspace matches that.", "Tidak ada workspace yang cocok.") : say("A workspace is where a team and its agents work on one project. Start one with New.", "Workspace adalah tempat tim dan agennya mengerjakan satu proyek. Mulai dengan Baru.")} />
          )}
        </>
      ) : null}
      {/* On <body>: this screen is its own layer below the dock, so a dialog inside it would sit under the dock. */}
      {creating && createPortal(
        <NewRoomDialog
          teams={teams}
          onClose={() => setCreating(false)}
          onOpened={(id) => {
            setCreating(false)
            void load().then(() => setPick(id))
            router.refresh()
          }}
        />,
        document.body,
      )}
    </div>
  )
}
