"use client"

/**
 * Inbox, the second tab of the iOS app. Follows desktop/aivory-ios-design (Inbox.html): a header,
 * an Approvals / Missions / Alerts switch, the newest approval as a full card with Reject and
 * Approve, and the rest as a grouped list with the tool's badge on each avatar.
 * Approvals read the same data as Console's rail (`useAgentApprovals`).
 */
import { useEffect, useMemo, useState } from "react"
import { AgentAvatar } from "@/components/office/AgentAvatar"
import { useSay } from "@/hooks/useSay"
import { asset } from "@/lib/asset"
import type { Say } from "@/lib/say"
import { ago } from "@/components/app/iosUi"
import { useAgentApprovals } from "@/hooks/useAgentApprovals"
import { useActiveRuns } from "@/hooks/useActiveRuns"
import { useConnectionAlerts } from "@/hooks/useConnectionAlerts"
import { describeTool, toolkitIconPath, type PendingApproval } from "@/lib/agentApprovals"
import { PREBUILT_AGENTS } from "@/lib/agentChat"

type Tab = "approvals" | "missions" | "alerts"

const nameOf = (type?: string) => PREBUILT_AGENTS.find((p) => p.type === type)?.name ?? "Agent"

/** The first long text among the arguments: the message, the body, the note a person is about to approve. */
function preview(a: PendingApproval): string | null {
  const texts = Object.entries(a.arguments ?? {}).filter(([, v]) => typeof v === "string" && (v as string).length > 0) as [string, string][]
  const pick = texts.find(([k]) => /body|message|text|content|note|description/i.test(k)) ?? texts.sort((x, y) => y[1].length - x[1].length)[0]
  return pick ? (pick[1].length > 220 ? `${pick[1].slice(0, 220)}…` : pick[1]) : null
}

/** The recipient, when the arguments name one. */
function recipient(a: PendingApproval): string | null {
  const hit = Object.entries(a.arguments ?? {}).find(([k, v]) => /^(to|recipient|email|phone|channel|attendees?)$/i.test(k) && (typeof v === "string" || typeof v === "number"))
  return hit ? String(hit[1]) : null
}

function Badge({ tool }: { tool: string }) {
  const icon = toolkitIconPath(tool)
  if (!icon) return null
  return (
    <span className="absolute -bottom-1 -right-1 flex h-[18px] w-[18px] items-center justify-center rounded-[6px] border-2 border-[#141b1e] bg-white">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={asset(icon)} alt="" className="h-3 w-3 object-contain" />
    </span>
  )
}

function Pill({ children, tone }: { children: React.ReactNode; tone?: "warn" | "ok" }) {
  return (
    <span className="inline-flex h-[26px] shrink-0 items-center gap-[7px] whitespace-nowrap rounded-lg border border-[rgb(214_234_240/0.09)] bg-[rgb(214_234_240/0.05)] px-2.5 text-[11px] font-medium text-[rgb(235_243_245/0.74)]">
      {tone && (
        <span
          aria-hidden="true"
          className="h-1.5 w-1.5 rounded-full"
          style={{ background: tone === "warn" ? "#c4562a" : "#9cc7d6", boxShadow: `0 0 0 3px color-mix(in srgb, ${tone === "warn" ? "#c4562a" : "#9cc7d6"} 22%, transparent)` }}
        />
      )}
      {children}
    </span>
  )
}

const card = "ios-glass rounded-[18px] border border-[rgb(214_234_240/0.14)]"

function Row({ avatar, title, sub, right, onClick }: { avatar: React.ReactNode; title: string; sub: string; right: React.ReactNode; onClick?: () => void }) {
  const Tag = onClick ? "button" : "div"
  return (
    <Tag type={onClick ? "button" : undefined} onClick={onClick} className="flex w-full items-center gap-3 border-b border-[rgb(214_234_240/0.09)] py-[13px] text-left last:border-b-0">
      {avatar}
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] font-medium leading-snug text-[#f3f5f5]">{title}</span>
        <span className="block text-xs leading-snug text-[#9aabb1]">{sub}</span>
      </span>
      {right}
    </Tag>
  )
}

function Empty({ title, text, action }: { title: string; text: string; action?: { label: string; run: () => void } }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-8 pb-16 text-center">
      <p className="text-[20px] font-semibold tracking-tight text-white/90">{title}</p>
      <p className="mt-1.5 max-w-[280px] text-[15px] leading-snug text-white/50">{text}</p>
      {action && (
        <button type="button" onClick={action.run} className="mt-5 h-11 rounded-full bg-white/[0.1] px-6 text-[15px] font-medium text-white active:scale-[0.97]">
          {action.label}
        </button>
      )}
    </div>
  )
}

/** Said above a list that is still the last good one. */
function StaleNote() {
  const say = useSay()
  return <p role="alert" className="m-0 px-1 text-[13px] text-[#eea079]">{say("Couldn’t refresh. Showing the last list.", "Gagal memuat ulang. Menampilkan daftar terakhir.")}</p>
}

function Approvals() {
  const say = useSay()
  const { byAgent, total, error, loaded, refetch, resolve } = useAgentApprovals()
  const [pickId, setPickId] = useState<string | null>(null)
  const [busy, setBusy] = useState<"approve" | "deny" | null>(null)
  const [failed, setFailed] = useState<string | null>(null)

  const all = useMemo(
    () =>
      Object.values(byAgent)
        .flat()
        .sort((a, b) => new Date(b.requested_at).getTime() - new Date(a.requested_at).getTime()),
    [byAgent],
  )
  const current = all.find((a) => a.id === pickId) ?? all[0]
  const rest = all.filter((a) => a.id !== current?.id)

  if (!loaded) return null
  if (error && !current) return <Empty title={say("Can’t load your Inbox", "Inbox Anda belum bisa dimuat")} text={say("Nothing was approved or denied. Check your connection and try again.", "Tidak ada yang disetujui atau ditolak. Periksa koneksi Anda, lalu coba lagi.")} action={{ label: say("Try again", "Coba lagi"), run: refetch }} />
  if (total === 0 || !current) return <Empty title={say("Nothing waiting", "Tidak ada yang menunggu")} text={say("When an agent needs a decision from you, it shows up here.", "Kalau agen butuh keputusan Anda, muncul di sini.")} />

  const decide = async (target: PendingApproval, decision: "approve" | "deny") => {
    setBusy(decision)
    setFailed(null)
    try {
      await resolve(target, decision)
      if (target.id === current.id) setPickId(null)
    } catch {
      setFailed(say("That didn’t go through, so nothing was sent. Check your connection and try again.", "Belum berhasil, jadi tidak ada yang dikirim. Periksa koneksi Anda, lalu coba lagi."))
    } finally {
      setBusy(null)
    }
  }
  const text = preview(current)
  const to = recipient(current)
  const icon = toolkitIconPath(current.tool_name)

  return (
    <>
      {error && <StaleNote />}
      <article className={`${card} flex flex-col gap-3 rounded-[20px] p-4 shadow-[0_8px_24px_rgb(0_0_0/0.24)]`}>
        <div className="flex items-center gap-2.5">
          <AgentAvatar type={current._agent_type} size={32} />
          <span className="flex-1 text-xs text-[#9aabb1]">
            {nameOf(current._agent_type)} · {ago(current.requested_at, say)}
          </span>
          <Pill>{describeTool(current.tool_name)}</Pill>
        </div>
        {text && <p className="m-0 rounded-xl bg-white/[0.04] px-3.5 py-3 text-[14px] leading-relaxed text-[rgb(235_243_245/0.82)]">{text}</p>}
        {to && (
          <div className="flex items-center gap-2 text-xs text-[#9aabb1]">
            {icon && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={asset(icon)} alt="" className="h-[18px] w-[18px] object-contain" />
            )}
            {say("To", "Kepada")} {to}
          </div>
        )}
        {failed && (
          <p role="alert" className="text-[13px] leading-snug text-white/80">
            {failed}
          </p>
        )}
        <div className="flex gap-2">
          <button
            type="button"
            aria-label={say("Reject", "Tolak")}
            disabled={busy !== null}
            onClick={() => decide(current, "deny")}
            className="flex h-[52px] w-[52px] flex-none items-center justify-center rounded-2xl border border-[rgb(214_234_240/0.09)] bg-[#1c262a] text-[rgb(235_243_245/0.74)] active:scale-[0.96] disabled:opacity-50"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => decide(current, "approve")}
            className="flex h-[52px] flex-1 items-center justify-center gap-2.5 rounded-2xl text-[15px] font-bold text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.22),0_8px_20px_rgb(71_103_115/0.32)] active:scale-[0.98] disabled:opacity-60"
            style={{ background: "radial-gradient(circle at 80% 85%, #c4562a 0%, rgb(196 86 42 / 0) 62%), radial-gradient(circle at 20% 15%, #4f717c 0%, #213c45 64%)" }}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M5 12.500l4.500 4.500L19 7.500" />
            </svg>
            {busy === "approve" ? say("Approving…", "Menyetujui…") : say("Approve", "Setujui")}
          </button>
        </div>
      </article>

      {rest.length > 0 && (
        <div className={`${card} px-4`}>
          {rest.map((a) => (
            <div key={a.id} className="flex items-center gap-2 border-b border-[rgb(214_234_240/0.09)] py-[13px] last:border-b-0">
              <button
                type="button"
                onClick={() => setPickId(a.id)}
                className="flex min-w-0 flex-1 items-center gap-3 text-left"
              >
                <span className="relative h-9 w-9 flex-none">
                  <AgentAvatar type={a._agent_type} size={36} />
                  <Badge tool={a.tool_name} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-medium text-[#f3f5f5]">{describeTool(a.tool_name)}</span>
                  <span className="block truncate text-xs text-[#9aabb1]">{`${nameOf(a._agent_type)} · ${ago(a.requested_at, say)}`}</span>
                </span>
              </button>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  aria-label={say(`Reject ${describeTool(a.tool_name)}`, `Tolak ${describeTool(a.tool_name)}`)}
                  disabled={busy !== null}
                  onClick={() => void decide(a, "deny")}
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/[0.06] text-white/75 active:scale-[0.96] disabled:opacity-50"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                    <path d="M6 6l12 12M18 6L6 18" />
                  </svg>
                </button>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void decide(a, "approve")}
                  className="h-9 rounded-xl border border-white/[0.14] bg-white/[0.12] px-3 text-xs font-semibold text-white hover:bg-white/[0.18] active:scale-[0.96] disabled:opacity-50"
                >
                  {say("Approve", "Setujui")}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  )
}

function Missions() {
  const say = useSay()
  const { runs, failed, loaded, refetch } = useActiveRuns()
  if (failed && runs.length === 0) return <Empty title={say("Can’t load your missions", "Tugas berjalan belum bisa dimuat")} text={say("Check your connection and try again.", "Periksa koneksi Anda, lalu coba lagi.")} action={{ label: say("Try again", "Coba lagi"), run: refetch }} />
  if (!loaded) return null
  if (runs.length === 0) return <Empty title={say("Nothing running", "Tidak ada yang berjalan")} text={say("Work your agents are doing right now shows up here.", "Pekerjaan yang sedang dilakukan agen Anda muncul di sini.")} />
  return (
    <>
    {failed && <StaleNote />}
    <div className={`${card} px-4`}>
      {runs.map((r, i) => (
        <Row
          key={`${r.agent_type}-${i}`}
          avatar={<AgentAvatar type={r.agent_type} size={36} />}
          title={say(`${nameOf(r.agent_type)} is working`, `${nameOf(r.agent_type)} sedang bekerja`)}
          sub={`${say("Started", "Mulai")} ${ago(r.started_at, say) || say("just now", "baru saja")}${r.channel ? ` · ${r.channel}` : ""}`}
          right={<Pill tone="ok">{say("Running", "Berjalan")}</Pill>}
        />
      ))}
    </div>
    </>
  )
}

function daysLeft(days: number | null, say: Say): string {
  if (days === null || days < 0) return say("replace the key", "ganti kuncinya")
  if (days === 0) return say("less than a day left", "sisa kurang dari sehari")
  return say(`${days} day${days === 1 ? "" : "s"} left`, `sisa ${days} hari`)
}

function Alerts() {
  const say = useSay()
  const { alertsByAgent, failed, loaded, refetch } = useConnectionAlerts()
  // The hook waits a moment for the rail's sake; here the list is the screen, so ask at once.
  useEffect(() => refetch(), [refetch])
  const list = Object.values(alertsByAgent).flat()
  if (failed && list.length === 0) return <Empty title={say("Can’t check your tools", "Tool Anda belum bisa dicek")} text={say("Check your connection and try again.", "Periksa koneksi Anda, lalu coba lagi.")} action={{ label: say("Try again", "Coba lagi"), run: refetch }} />
  if (!loaded) return null
  if (list.length === 0) return <Empty title={say("All clear", "Semua aman")} text={say("Problems with your connected tools show up here.", "Masalah pada tool yang terhubung muncul di sini.")} />
  return (
    <>
    {failed && <StaleNote />}
    <div className={`${card} px-4`}>
      {list.map((a) => (
        <Row
          key={a.id}
          avatar={<AgentAvatar type={a.agentType} size={36} />}
          title={a.state === "failed" ? say(`${a.serverName} needs reconnecting`, `${a.serverName} perlu dihubungkan ulang`) : (a.daysLeft ?? 0) < 0 ? say(`${a.serverName} key has ended`, `Kunci ${a.serverName} sudah berakhir`) : say(`${a.serverName} key ends soon`, `Kunci ${a.serverName} segera berakhir`)}
          sub={a.state === "failed" ? say(`${nameOf(a.agentType)} needs you to reconnect on your Mac`, `Hubungkan ulang untuk ${nameOf(a.agentType)} di Mac Anda`) : `${nameOf(a.agentType)} · ${daysLeft(a.daysLeft, say)}`}
          right={<Pill tone="warn">{a.state === "failed" ? say("Error", "Bermasalah") : (a.daysLeft ?? 0) < 0 ? say("Ended", "Berakhir") : say("Expiring", "Segera berakhir")}</Pill>}
        />
      ))}
    </div>
    </>
  )
}

export default function InboxPage() {
  const say = useSay()
  const [tab, setTab] = useState<Tab>("approvals")
  const tabs: [Tab, string][] = [["approvals", say("Approvals", "Persetujuan")], ["missions", say("Missions", "Berjalan")], ["alerts", say("Alerts", "Peringatan")]]

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-[640px] flex-1 flex-col">
      <header className="ios-header">
        <div className="ios-header__title">
          <span className="ios-header__tile" aria-hidden="true">
            <svg width="19" height="19" viewBox="0 0 24 24">
              <rect fill="currentColor" fillOpacity=".45" x="5.500" y="3" width="13" height="11" rx="3.500" />
              <path fill="currentColor" d="M2 13.500A1.500 1.500 0 013.500 12H8a1 1 0 011 1 3 3 0 006 0 1 1 0 011-1h4.500a1.500 1.500 0 011.500 1.500V17a4 4 0 01-4 4H6a4 4 0 01-4-4z" />
            </svg>
          </span>
          <h1>Inbox</h1>
        </div>
      </header>
      <div role="group" aria-label={say("Inbox view", "Tampilan Inbox")} className="ios-glass-seg mx-5 mb-3.5 flex gap-1 rounded-full border border-[rgb(214_234_240/0.09)] bg-black/30 p-[3px]">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={tab === id}
            onClick={() => setTab(id)}
            className={`min-h-9 flex-1 rounded-full text-xs font-bold ${tab === id ? "bg-[#f3f5f5] text-[#141a1d]" : "text-[#9aabb1]"}`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto px-4 pb-4">
        {tab === "approvals" ? <Approvals /> : tab === "missions" ? <Missions /> : <Alerts />}
      </div>
    </div>
  )
}
