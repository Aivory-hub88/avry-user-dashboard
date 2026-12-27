"use client"

/**
 * CRM, the third tab of the iOS app. Follows desktop/aivory-ios-design (CRM.html): a header with
 * search and add, a Deals / Companies / People switch, and one grouped list per view. Deals open
 * the deal screen; people carry a call button. Reads the same data as the web CRM (`crmApi`).
 */
import { useCallback, useEffect, useMemo, useState } from "react"
import { useSay } from "@/hooks/useSay"
import type { Say } from "@/lib/say"
import { readCached, writeCached } from "@/lib/swrCache"
import { Initials, RoundButton, Row, Screen, Tile, CallIcon, card, money, stageLabel } from "@/components/app/iosUi"
import { crmHref } from "@/components/crm/crmUi"
import { crmApi, type Activity, type Company, type Contact, type Deal } from "@/lib/crmClient"
import { closedAgo, daysSince } from "@/lib/crmContacts"
import { telHref } from "@/lib/crmLabels"
import { OPEN_STAGES } from "@/lib/crmPipeline"

type Tab = "deals" | "companies" | "people"
const tabsFor = (say: Say): [Tab, string][] => [["deals", say("Deals", "Deal")], ["companies", say("Companies", "Perusahaan")], ["people", say("People", "Orang")]]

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

function quiet(deal: Deal, last: Map<string, string>, say: Say): string {
  const stage = stageLabel(deal.stage, say)
  const seen = last.get(deal.id) ?? deal.updated_at ?? deal.created_at
  const d = daysSince(seen)
  if (deal.stage === "won" || deal.stage === "lost") return `${stage} · ${closedAgo(d, say)}`
  if (d === null || d < 1) return `${stage} · ${last.has(deal.id) ? say("active today", "aktif hari ini") : say("new today", "baru hari ini")}`
  return `${stage} · ${say(`quiet ${d} day${d === 1 ? "" : "s"}`, `sepi ${d} hari`)}`
}

export default function IosCrm() {
  const say = useSay()
  const tabs = tabsFor(say)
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
      setAddError(say("That wasn’t saved. Check your connection and try again.", "Belum tersimpan. Periksa koneksi Anda, lalu coba lagi."))
    } finally {
      setBusy(false)
    }
  }

  const loaded = deals && companies && contacts
  const noun = tab === "deals" ? say("deal", "deal") : tab === "companies" ? say("company", "perusahaan") : say("person", "orang")

  const list = () => {
    if (!loaded) return null
    if (tab === "deals") {
      const rows = deals.filter((d) => !d.archived_at && match(d.title))
      if (rows.length === 0) return <Screen title={needle ? say("No matches", "Tidak ada yang cocok") : say("No deals yet", "Belum ada deal")} text={needle ? say("Nothing in Deals matches that.", "Tidak ada deal yang cocok.") : say("Add your first deal with the plus button.", "Tambahkan deal pertama Anda dengan tombol tambah.")} />
      return (
        <div className={`${card} px-4`}>
          {rows.map((d) => (
            <Row
              key={d.id}
              href={crmHref("deal", d.id)}
              lead={<Tile id={d.id}><Glyph kind="deal" /></Tile>}
              title={d.title}
              sub={quiet(d, last, say)}
              right={d.value != null ? <span className="text-[14px] text-[#f3f5f5]">{money(d.value, d.currency)}</span> : null}
            />
          ))}
        </div>
      )
    }
    if (tab === "companies") {
      const rows = companies.filter((c) => !c.archived_at && match(c.name))
      if (rows.length === 0) return <Screen title={needle ? say("No matches", "Tidak ada yang cocok") : say("No companies yet", "Belum ada perusahaan")} text={needle ? say("Nothing in Companies matches that.", "Tidak ada perusahaan yang cocok.") : say("Add a company with the plus button.", "Tambahkan perusahaan dengan tombol tambah.")} />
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
                sub={say(`${people} contact${people === 1 ? "" : "s"} · ${open} open deal${open === 1 ? "" : "s"}`, `${people} kontak · ${open} deal terbuka`)}
              />
            )
          })}
        </div>
      )
    }
    const rows = contacts.filter((p) => !p.archived_at && match(p.name))
    if (rows.length === 0) return <Screen title={needle ? say("No matches", "Tidak ada yang cocok") : say("No people yet", "Belum ada orang")} text={needle ? say("Nobody in People matches that.", "Tidak ada orang yang cocok.") : say("Add a person with the plus button.", "Tambahkan orang dengan tombol tambah.")} />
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
              actions={tel ? <RoundButton label={say(`Call ${p.name}`, `Telepon ${p.name}`)} href={tel}><CallIcon /></RoundButton> : null}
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
          <button type="button" aria-label={say("Search CRM", "Cari di CRM")} onClick={() => { setSearching((s) => !s); setQ("") }} className="ios-header__btn">
            <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="11" cy="11" r="6.500" fill="none" stroke="currentColor" strokeWidth="2.200" />
              <path d="M16 16l4.500 4.500" fill="none" stroke="currentColor" strokeWidth="2.200" strokeLinecap="round" />
            </svg>
          </button>
          <button type="button" aria-label={say(`Add a ${noun}`, `Tambah ${noun}`)} onClick={() => { setAdding(true); setAddError(null) }} className="ios-header__btn">
            <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
              <path fill="none" stroke="currentColor" strokeWidth="2.400" strokeLinecap="round" strokeLinejoin="round" d="M12 5.500v13M5.500 12h13" />
            </svg>
          </button>
        </div>
      </header>
      <div role="group" aria-label={say("CRM list", "Daftar CRM")} className="ios-glass-seg mx-5 mb-3.5 flex gap-1 rounded-full border border-[rgb(214_234_240/0.09)] bg-black/30 p-[3px]">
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
      {searching && (
        <div className="mx-4 mb-3">
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={say(`Search ${tabs.find(([id]) => id === tab)?.[1]}`, `Cari ${noun}`)}
            aria-label={say("Search CRM", "Cari di CRM")}
            className="h-11 w-full rounded-full border border-[rgb(214_234_240/0.09)] bg-[#141b1e] px-5 text-[15px] text-[#f3f5f5] outline-none placeholder:text-[#9aabb1]"
          />
        </div>
      )}
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto px-4 pb-4">
        {failed && loaded && <p role="alert" className="m-0 px-1 text-[13px] text-[#eea079]">{say("Couldn’t refresh. Showing the last list.", "Gagal memuat ulang. Menampilkan daftar terakhir.")}</p>}
        {failed && !loaded ? (
          <Screen title={say("Can’t load your CRM", "CRM belum bisa dimuat")} text={say("Your deals, companies and people are safe. Check your connection and try again.", "Data deal, perusahaan, dan orang Anda aman. Periksa koneksi Anda, lalu coba lagi.")} action={{ label: say("Try again", "Coba lagi"), run: () => void load() }} />
        ) : (
          list()
        )}
      </div>
      {adding && (
        <div data-ios-bottom-sheet data-no-swipe className="fixed inset-x-0 bottom-0 z-50 flex flex-col gap-3 rounded-t-[28px] border-t border-[rgb(214_234_240/0.12)] bg-[#141b1e] px-5 pb-8 pt-5 shadow-[0_-20px_40px_rgba(0,0,0,0.4)]">
          <p className="text-[17px] font-medium text-[#f3f5f5]">{say(`New ${noun}`, `${noun.charAt(0).toUpperCase()}${noun.slice(1)} baru`)}</p>
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void add()}
            placeholder={tab === "deals" ? say("Deal name", "Nama deal") : say("Name", "Nama")}
            aria-label={say(`${noun} name`, `Nama ${noun}`)}
            className="h-12 w-full rounded-2xl border border-[rgb(214_234_240/0.09)] bg-[#0e1315] px-4 text-[16px] text-[#f3f5f5] outline-none placeholder:text-[#9aabb1]"
          />
          {addError && <p role="alert" className="text-[13px] text-white/65">{addError}</p>}
          <div className="flex gap-3">
            <button type="button" onClick={() => setAdding(false)} className="h-12 flex-1 rounded-full bg-[rgb(214_234_240/0.08)] text-[15px] font-medium text-[#f3f5f5] active:scale-[0.97]">
              {say("Cancel", "Batal")}
            </button>
            <button
              type="button"
              onClick={() => void add()}
              disabled={!name.trim() || busy}
              className="h-12 flex-1 rounded-full bg-[rgb(214_234_240/0.08)] text-[15px] font-semibold text-[#f3f5f5] active:scale-[0.97] disabled:opacity-40"
            >
              {busy ? say("Adding…", "Menambahkan…") : say("Add", "Tambah")}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
