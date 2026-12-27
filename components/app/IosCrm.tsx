"use client"

/**
 * CRM, the third tab of the iOS app. Follows desktop/aivory-ios-design (CRM.html): a header with
 * search and add, a Deals / Companies / People switch, and one grouped list per view. Deals open
 * the deal screen; people carry a call button. Reads the same data as the web CRM (`crmApi`).
 */
import { useCallback, useEffect, useMemo, useState } from "react"
import { readCached, writeCached } from "@/lib/swrCache"
import { Initials, RoundButton, Row, Screen, Tile, CallIcon, card, money } from "@/components/app/iosUi"
import { STAGE_LABEL, crmHref } from "@/components/crm/crmUi"
import { crmApi, type Activity, type Company, type Contact, type Deal } from "@/lib/crmClient"
import { closedAgo, daysSince } from "@/lib/crmContacts"
import { telHref } from "@/lib/crmLabels"
import { OPEN_STAGES } from "@/lib/crmPipeline"

type Tab = "deals" | "companies" | "people"
const TABS: [Tab, string][] = [["deals", "Deals"], ["companies", "Companies"], ["people", "People"]]

function Glyph({ kind }: { kind: "deal" | "company" }) {
  return kind === "deal" ? (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" fillOpacity=".45" d="M3 8a3 3 0 013-3h12a3 3 0 013 3v9a3 3 0 01-3 3H6a3 3 0 01-3-3z" />
      <path fill="currentColor" d="M8 5a2 2 0 012-2h4a2 2 0 012 2v1H8zM3 12h18v1a3 3 0 01-3 3H6a3 3 0 01-3-3z" />
    </svg>
  ) : (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" fillOpacity=".45" d="M4 21V6a2 2 0 012-2h7a2 2 0 012 2v15z" />
      <path fill="currentColor" d="M15 10h3a2 2 0 012 2v9h-5zM7.500 8h2v2h-2zm0 4h2v2h-2zm0 4h2v2h-2z" />
    </svg>
  )
}

function quiet(deal: Deal, last: Map<string, string>): string {
  const stage = STAGE_LABEL[deal.stage]
  const seen = last.get(deal.id) ?? deal.updated_at ?? deal.created_at
  const d = daysSince(seen)
  if (deal.stage === "won" || deal.stage === "lost") return `${stage} · ${closedAgo(d)}`
  if (d === null || d < 1) return `${stage} · ${last.has(deal.id) ? "active today" : "new today"}`
  return `${stage} · quiet ${d} day${d === 1 ? "" : "s"}`
}

export default function IosCrm() {
  const [tab, setTab] = useState<Tab>("deals")
  const [deals, setDeals] = useState<Deal[] | null>(() => readCached<Deal[]>("ios-crm-deals"))
  const [companies, setCompanies] = useState<Company[] | null>(() => readCached<Company[]>("ios-crm-companies"))
  const [contacts, setContacts] = useState<Contact[] | null>(() => readCached<Contact[]>("ios-crm-contacts"))
  const [activities, setActivities] = useState<Activity[]>([])
  const [failed, setFailed] = useState(false)
  const [searching, setSearching] = useState(false)
  const [q, setQ] = useState("")
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState("")
  const [busy, setBusy] = useState(false)
  const [addError, setAddError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const [d, c, p, a] = await Promise.all([
        crmApi.deals.list(),
        crmApi.companies.list(),
        crmApi.contacts.list(),
        crmApi.activities.list().catch(() => [] as Activity[]),
      ])
      writeCached("ios-crm-deals", d)
      writeCached("ios-crm-companies", c)
      writeCached("ios-crm-contacts", p)
      setDeals(d)
      setCompanies(c)
      setContacts(p)
      setActivities(a)
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount, result lands in state
    void load()
  }, [load])

  const last = useMemo(() => {
    const m = new Map<string, string>()
    for (const a of activities) {
      if (a.subject_type !== "deal") continue
      const cur = m.get(a.subject_id)
      if (!cur || a.occurred_at > cur) m.set(a.subject_id, a.occurred_at)
    }
    return m
  }, [activities])

  const companyName = useMemo(() => new Map((companies ?? []).map((c) => [c.id, c.name])), [companies])
  const needle = q.trim().toLowerCase()
  const match = (s: string) => !needle || s.toLowerCase().includes(needle)

  const add = async () => {
    const v = name.trim()
    if (!v || busy) return
    setBusy(true)
    setAddError(null)
    try {
      if (tab === "deals") await crmApi.deals.create({ title: v })
      else if (tab === "companies") await crmApi.companies.create({ name: v })
      else await crmApi.contacts.create({ name: v })
      setName("")
      setAdding(false)
      await load()
    } catch {
      setAddError("That wasn’t saved. Check your connection and try again.")
    } finally {
      setBusy(false)
    }
  }

  const loaded = deals && companies && contacts
  const noun = tab === "deals" ? "deal" : tab === "companies" ? "company" : "person"

  const list = () => {
    if (!loaded) return null
    if (tab === "deals") {
      const rows = deals.filter((d) => !d.archived_at && match(d.title))
      if (rows.length === 0) return <Screen title={needle ? "No matches" : "No deals yet"} text={needle ? "Nothing in Deals matches that." : "Add your first deal with the plus button."} />
      return (
        <div className={`${card} px-4`}>
          {rows.map((d) => (
            <Row
              key={d.id}
              href={crmHref("deal", d.id)}
              lead={<Tile id={d.id}><Glyph kind="deal" /></Tile>}
              title={d.title}
              sub={quiet(d, last)}
              right={d.value != null ? <span className="text-[14px] text-[#f3f5f5]">{money(d.value, d.currency)}</span> : null}
            />
          ))}
        </div>
      )
    }
    if (tab === "companies") {
      const rows = companies.filter((c) => !c.archived_at && match(c.name))
      if (rows.length === 0) return <Screen title={needle ? "No matches" : "No companies yet"} text={needle ? "Nothing in Companies matches that." : "Add a company with the plus button."} />
      return (
        <div className={`${card} px-4`}>
          {rows.map((c) => {
            const people = contacts.filter((p) => p.company_id === c.id && !p.archived_at).length
            const open = deals.filter((d) => d.company_id === c.id && !d.archived_at && OPEN_STAGES.includes(d.stage)).length
            return (
              <Row
                key={c.id}
                href={crmHref("company", c.id)}
                lead={<Tile id={c.id}><Glyph kind="company" /></Tile>}
                title={c.name}
                sub={`${people} contact${people === 1 ? "" : "s"} · ${open} open deal${open === 1 ? "" : "s"}`}
              />
            )
          })}
        </div>
      )
    }
    const rows = contacts.filter((p) => !p.archived_at && match(p.name))
    if (rows.length === 0) return <Screen title={needle ? "No matches" : "No people yet"} text={needle ? "Nobody in People matches that." : "Add a person with the plus button."} />
    return (
      <div className={`${card} px-4`}>
        {rows.map((p) => {
          const tel = telHref(p.phone)
          return (
            <Row
              key={p.id}
              href={crmHref("contact", p.id)}
              lead={<Initials name={p.name} />}
              title={p.name}
              sub={(p.company_id && companyName.get(p.company_id)) || p.title || p.email || ""}
              actions={tel ? <RoundButton label={`Call ${p.name}`} href={tel}><CallIcon /></RoundButton> : null}
            />
          )
        })}
      </div>
    )
  }

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-[640px] flex-1 flex-col">
      <header className="ios-header">
        <div className="ios-header__title">
          <span className="ios-header__tile" aria-hidden="true">
            <svg width="19" height="19" viewBox="0 0 24 24">
              <circle fill="currentColor" fillOpacity=".45" cx="9" cy="8" r="4" />
              <path fill="currentColor" fillOpacity=".45" d="M1.500 20c0-3.600 3.200-5.500 7.500-5.500s7.500 1.900 7.500 5.500z" />
              <circle fill="currentColor" cx="17" cy="9" r="3" />
              <path fill="currentColor" d="M15 14.200c.6-.1 1.300-.2 2-.2 3.300 0 5.500 1.500 5.500 4.500V20H17.500c0-2.300-.9-4.200-2.500-5.800z" />
            </svg>
          </span>
          <h1>CRM</h1>
        </div>
        <div className="ios-header__actions">
          <button type="button" aria-label="Search CRM" onClick={() => { setSearching((s) => !s); setQ("") }} className="ios-header__btn">
            <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="11" cy="11" r="6.500" fill="none" stroke="currentColor" strokeWidth="2.200" />
              <path d="M16 16l4.500 4.500" fill="none" stroke="currentColor" strokeWidth="2.200" strokeLinecap="round" />
            </svg>
          </button>
          <button type="button" aria-label={`Add a ${noun}`} onClick={() => { setAdding(true); setAddError(null) }} className="ios-header__btn">
            <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
              <path fill="none" stroke="currentColor" strokeWidth="2.400" strokeLinecap="round" strokeLinejoin="round" d="M12 5.500v13M5.500 12h13" />
            </svg>
          </button>
        </div>
      </header>
      <div role="group" aria-label="CRM list" className="ios-glass-seg mx-5 mb-3.5 flex gap-1 rounded-full border border-[rgb(214_234_240/0.09)] bg-black/30 p-[3px]">
        {TABS.map(([id, label]) => (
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
      {searching && (
        <div className="mx-4 mb-3">
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={`Search ${TABS.find(([id]) => id === tab)?.[1]}`}
            aria-label="Search CRM"
            className="h-11 w-full rounded-full border border-[rgb(214_234_240/0.09)] bg-[#141b1e] px-5 text-[15px] text-[#f3f5f5] outline-none placeholder:text-[#9aabb1]"
          />
        </div>
      )}
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto px-4 pb-4">
        {failed && loaded && <p role="alert" className="m-0 px-1 text-[13px] text-[#eea079]">Couldn’t refresh. Showing the last list.</p>}
        {failed && !loaded ? (
          <Screen title="Can’t load your CRM" text="Your deals, companies and people are safe. Check your connection and try again." action={{ label: "Try again", run: () => void load() }} />
        ) : (
          list()
        )}
      </div>
      {adding && (
        <div data-ios-bottom-sheet data-no-swipe className="fixed inset-x-0 bottom-0 z-50 flex flex-col gap-3 rounded-t-[28px] border-t border-[rgb(214_234_240/0.12)] bg-[#141b1e] px-5 pb-8 pt-5 shadow-[0_-20px_40px_rgba(0,0,0,0.4)]">
          <p className="text-[17px] font-medium text-[#f3f5f5]">New {noun}</p>
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void add()}
            placeholder={tab === "deals" ? "Deal name" : "Name"}
            aria-label={`${noun} name`}
            className="h-12 w-full rounded-2xl border border-[rgb(214_234_240/0.09)] bg-[#0e1315] px-4 text-[16px] text-[#f3f5f5] outline-none placeholder:text-[#9aabb1]"
          />
          {addError && <p role="alert" className="text-[13px] text-white/65">{addError}</p>}
          <div className="flex gap-3">
            <button type="button" onClick={() => setAdding(false)} className="h-12 flex-1 rounded-full bg-[rgb(214_234_240/0.08)] text-[15px] font-medium text-[#f3f5f5] active:scale-[0.97]">
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void add()}
              disabled={!name.trim() || busy}
              className="h-12 flex-1 rounded-full bg-[rgb(214_234_240/0.08)] text-[15px] font-semibold text-[#f3f5f5] active:scale-[0.97] disabled:opacity-40"
            >
              {busy ? "Adding…" : "Add"}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
