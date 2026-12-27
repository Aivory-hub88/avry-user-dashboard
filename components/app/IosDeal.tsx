"use client"

/**
 * One deal in the iOS app. Follows desktop/aivory-ios-design (Deal.html): back to CRM, the deal's
 * name and value, a stage tracker, the people on it with call and WhatsApp, the timeline, and an
 * "Add a note" bar. Tapping a stage moves the deal. Data comes from `crmApi`, as on the web.
 */
import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { AgentAvatar } from "@/components/office/AgentAvatar"
import { CallIcon, Initials, RoundButton, Row, Screen, Tile, ago, card, money } from "@/components/app/iosUi"
import WhatsappIcon from "@/components/crm/WhatsappIcon"
import { STAGE_LABEL, crmHref } from "@/components/crm/crmUi"
import ErrorNote from "@/components/shared/ErrorNote"
import { agentLabel, KIND_META, type SubjectType } from "@/lib/crmActivity"
import { crmApi, type Activity, type Contact, type Deal, type DealStage } from "@/lib/crmClient"
import { telHref, whatsappHref } from "@/lib/crmLabels"

const TRACK: DealStage[] = ["lead", "qualified", "proposal", "won"]

function who(a: Activity): string {
  return a.owner_agent ? agentLabel(a.owner_agent).replace(/ \(agent\)$/, "") : "You"
}

export default function IosDeal({ id }: { id: string }) {
  const [deal, setDeal] = useState<Deal | null>(null)
  const [people, setPeople] = useState<Contact[]>([])
  const [activities, setActivities] = useState<Activity[]>([])
  const [state, setState] = useState<"loading" | "ready" | "missing" | "failed">("loading")
  const [note, setNote] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const d = await crmApi.deals.get(id)
      const [all, acts] = await Promise.all([
        crmApi.contacts.list(),
        crmApi.activities.list({ subject_type: "deal" as SubjectType, subject_id: id }).catch(() => [] as Activity[]),
      ])
      setDeal(d)
      setPeople(all.filter((c) => d.contact_ids.includes(c.id)))
      setActivities([...acts].sort((a, b) => b.occurred_at.localeCompare(a.occurred_at)))
      setState("ready")
    } catch (e) {
      // A failed refresh keeps the deal that is on screen; only an empty screen says it failed.
      const missing = (e as { status?: number }).status === 404
      setState((s) => (missing ? "missing" : s === "ready" ? s : "failed"))
    }
  }, [id])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount, result lands in state
    void load()
  }, [load])

  const setStage = async (stage: DealStage) => {
    if (!deal || deal.stage === stage) return
    const before = deal
    setDeal({ ...deal, stage })
    setError(null)
    try {
      setDeal(await crmApi.deals.setStage(deal.id, stage))
    } catch {
      setDeal(before)
      setError("The stage didn’t change. Check your connection and try again.")
    }
  }

  const addNote = async () => {
    const body = note.trim()
    if (!body || busy) return
    setBusy(true)
    setError(null)
    try {
      await crmApi.activities.create({ kind: "note", subject_type: "deal", subject_id: id, body })
      setNote("")
      await load()
    } catch {
      setError("The note wasn’t saved. Check your connection and try again.")
    } finally {
      setBusy(false)
    }
  }

  const back = (
    <header data-ios-screen className="px-5 pb-1.5" style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 6px)" }}>
      <Link href={crmHref("deals")} className="inline-flex min-h-11 items-center gap-1 text-[14px] text-[#9aabb1]" style={{ textDecoration: "none" }}>
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
          <path fill="none" stroke="currentColor" strokeWidth="2.400" strokeLinecap="round" strokeLinejoin="round" d="M15 5l-7 7 7 7" />
        </svg>
        CRM
      </Link>
    </header>
  )

  if (state !== "ready" || !deal) {
    return (
      <div className="mx-auto flex min-h-0 w-full max-w-[640px] flex-1 flex-col">
        {back}
        {state === "loading" ? null : state === "missing" ? (
          <Screen title="Deal not found" text="It may have been archived or deleted." />
        ) : (
          <Screen title="Can’t load this deal" text="Check your connection and try again." action={{ label: "Try again", run: () => { setState("loading"); void load() } }} />
        )}
      </div>
    )
  }

  const reached = deal.stage === "lost" ? -1 : TRACK.indexOf(deal.stage)

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-[640px] flex-1 flex-col">
      {back}
      <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-auto px-4 pb-3.5 pt-1">
        <div className="flex items-center gap-3.5 px-1">
          <Tile id={deal.id} size={48}>
            <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
              <path fill="currentColor" fillOpacity=".45" d="M3 8a3 3 0 013-3h12a3 3 0 013 3v9a3 3 0 01-3 3H6a3 3 0 01-3-3z" />
              <path fill="currentColor" d="M8 5a2 2 0 012-2h4a2 2 0 012 2v1H8zM3 12h18v1a3 3 0 01-3 3H6a3 3 0 01-3-3z" />
            </svg>
          </Tile>
          <div className="min-w-0">
            <p className="truncate text-[20px] font-medium text-[#f3f5f5]">{deal.title}</p>
            <p className="text-[30px] font-light leading-tight tracking-[-0.02em] text-[#f3f5f5]">{deal.value != null ? money(deal.value, deal.currency) : "No value"}</p>
          </div>
        </div>

        <div className="flex gap-1.5 px-1" role="group" aria-label="Stage">
          {TRACK.map((s, i) => (
            <button key={s} type="button" aria-pressed={deal.stage === s} onClick={() => void setStage(s)} className="flex min-h-11 flex-1 flex-col items-stretch justify-center gap-1.5 text-left">
              <span className="h-1 rounded-[9px]" style={{ background: i <= reached ? "#e49a3a" : "#26343a" }} />
              <span className="text-[11px]" style={{ color: i <= reached ? "#f3f5f5" : "#9aabb1" }}>{STAGE_LABEL[s]}</span>
            </button>
          ))}
        </div>
        {deal.stage === "lost" && <p className="px-1 text-[13px] text-[#9aabb1]">This deal was marked Lost.</p>}
        {error && <ErrorNote>{error}</ErrorNote>}

        {people.length > 0 && (
          <div className={`${card} px-4`}>
            {people.map((p) => {
              const tel = telHref(p.phone)
              const wa = whatsappHref(p.phone)
              return (
                <Row
                  key={p.id}
                  href={crmHref("contact", p.id)}
                  lead={<Initials name={p.name} />}
                  title={p.name}
                  sub={p.title || p.email || ""}
                  actions={
                    <>
                      {tel && <RoundButton label={`Call ${p.name}`} href={tel}><CallIcon /></RoundButton>}
                      {wa && <RoundButton label={`WhatsApp ${p.name}`} href={wa}><WhatsappIcon size={20} brand /></RoundButton>}
                    </>
                  }
                />
              )
            })}
          </div>
        )}

        <p className="px-1 text-xs text-[#9aabb1]">Timeline</p>
        {activities.length === 0 ? (
          <p className="px-1 text-[14px] text-[#9aabb1]">Nothing logged yet. Add a note below.</p>
        ) : (
          <div className={`${card} px-4`}>
            {activities.map((a) => (
              <Row
                key={a.id}
                lead={a.owner_agent ? <AgentAvatar type={a.owner_agent} size={36} /> : <Initials name="You" />}
                title={a.body?.trim() || KIND_META[a.kind].label}
                wrap
                sub={`${who(a)} · ${ago(a.occurred_at)}`}
              />
            ))}
          </div>
        )}
      </div>
      <div className="px-4 pb-3.5">
        <div data-ios-composer className="flex items-center gap-2 rounded-full border border-[rgb(214_234_240/0.09)] bg-[#141b1e] py-1.5 pl-[18px] pr-1.5 shadow-[0_8px_24px_rgba(0,0,0,0.24)]">
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void addNote()}
            aria-label="Add a note"
            placeholder="Add a note"
            className="min-w-0 flex-1 border-0 bg-transparent text-[15px] text-[#f3f5f5] outline-none placeholder:text-[#9aabb1]"
          />
          <button
            type="button"
            data-ios-composer-send
            aria-label="Save note"
            onClick={() => void addNote()}
            disabled={!note.trim() || busy}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full active:scale-[0.97] disabled:opacity-40"
          >
            <svg width="19" height="19" viewBox="0 0 24 24" aria-hidden="true">
              <path fill="none" stroke="currentColor" strokeWidth="2.400" strokeLinecap="round" strokeLinejoin="round" d="M12 19V5M5.500 11.500L12 5l6.500 6.500" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  )
}
