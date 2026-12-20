"use client"

/**
 * "Let agents message people" panel (inside the CRM's WhatsApp drawer): the contacts an agent may message, the
 * per-agent switch (off by default) and, for Aivory staff, the global kill switch. Every send still needs the
 * owner's approval on the exact text; this panel only decides who can be asked about and which agents may ask.
 * Text lives in span/div only (see CrmApp).
 */
import { useCallback, useEffect, useState } from "react"
import GlassSwitch from "@/components/shared/GlassSwitch"
import ErrorNote from "@/components/shared/ErrorNote"
import { Button, fieldClass } from "@/components/requests/requestUi"
import { waApi, type WaAgentOption } from "@/lib/whatsappClient"
import { outboundApi, type LogEntry, type OutboundContact } from "@/lib/whatsappOutboundClient"

const LOG_LABEL: Record<string, string> = { sent: "Sent", rejected: "Refused", failed: "Failed", approval_requested: "Awaiting approval", approval_rejected: "You declined" }
const LOG_TONE: Record<string, string> = {
  sent: "bg-emerald-400/15 text-emerald-200",
  rejected: "bg-rose-400/15 text-rose-200",
  failed: "bg-rose-400/15 text-rose-200",
  approval_requested: "bg-sky-400/15 text-sky-200",
}

function ContactRow({ c, onRemove, busy }: { c: OutboundContact; onRemove: () => void; busy: boolean }) {
  const [confirm, setConfirm] = useState(false)
  const open = c.window_open
  return (
    <li className="flex items-center gap-3 rounded-xl border border-line px-3 py-2.5">
      <div className="min-w-0 flex-1">
        <div className="truncate text-[12.5px] text-white/90">{c.name ?? "Unnamed"}</div>
        <div className="text-[11.5px] text-white/45">{c.masked_number}</div>
      </div>
      {c.opted_out ? (
        <span className="rounded-full bg-rose-400/15 px-2 py-0.5 text-[11px] text-rose-200">Opted out</span>
      ) : (
        <span className={`rounded-full px-2 py-0.5 text-[11px] ${open ? "bg-emerald-400/15 text-emerald-200" : "bg-white/[0.06] text-white/55"}`}>
          {open ? "24h window open" : "Window closed"}
        </span>
      )}
      {confirm ? (
        <span className="flex items-center gap-1.5">
          <Button onClick={() => { setConfirm(false); onRemove() }} disabled={busy}>Remove</Button>
          <Button onClick={() => setConfirm(false)}>Keep</Button>
        </span>
      ) : (
        <button type="button" onClick={() => setConfirm(true)} aria-label={`Remove ${c.name ?? "contact"}`} className="text-[12px] text-white/45 hover:text-white/85">
          Remove
        </button>
      )}
    </li>
  )
}

export default function WhatsappOutbound() {
  const [contacts, setContacts] = useState<OutboundContact[] | null>(null)
  const [agents, setAgents] = useState<WaAgentOption[]>([])
  const [agentOn, setAgentOn] = useState<Record<string, boolean> | null>(null)
  const [log, setLog] = useState<LogEntry[] | null>(null)
  const [logFailed, setLogFailed] = useState(false)
  const [canPause, setCanPause] = useState(false)
  const [paused, setPaused] = useState<{ paused: boolean; reason: string | null } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [name, setName] = useState("")
  const [number, setNumber] = useState("")
  const [attested, setAttested] = useState(false)

  const load = useCallback(async () => {
    try {
      setContacts(await outboundApi.contacts())
    } catch (e) {
      setContacts([])
      setError((e as Error).message)
    }
  }, [])
  useEffect(() => {
    outboundApi.contacts().then(setContacts, (e: Error) => {
      setContacts([])
      setError(e.message)
    })
    waApi.settings().then((s) => setAgents(s.agents), () => undefined)
    outboundApi.agents().then(setAgentOn, () => setAgentOn({}))
    outboundApi.log().then(setLog, () => setLogFailed(true))
    outboundApi.state().then((st) => setPaused({ paused: st.paused, reason: st.reason }), () => undefined)
    outboundApi.canPause().then(setCanPause, () => undefined)
  }, [])

  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await fn()
    } catch (e) {
      setError((e as Error).message)
    }
    setBusy(false)
  }

  const canAdd = name.trim() !== "" && number.trim() !== "" && attested && !busy

  return (
    <div className="space-y-3 rounded-2xl border border-line px-4 py-4">
      <div className="text-[13px] text-white/90">Let your agents message people</div>
      <div className="text-[12px] leading-relaxed text-white/55">
        An agent can only message a contact you added here, and only after you approve the exact text. Messages go out from Aivory’s WhatsApp number. Off for every agent until you switch it on.
      </div>
      {paused?.paused && <ErrorNote>Sending to contacts is paused by Aivory{paused.reason ? ` (${paused.reason})` : ""}. Approvals will be refused until it resumes.</ErrorNote>}
      {error && <ErrorNote>{error}</ErrorNote>}

      <div className="text-[11px] uppercase tracking-wide text-white/40">Contacts</div>
      {contacts === null ? (
        <div className="h-12 animate-pulse rounded-xl bg-white/[0.03]" />
      ) : contacts.length === 0 ? (
        <div className="text-[12px] text-white/45">No contacts yet.</div>
      ) : (
        <ul className="space-y-1.5">
          {contacts.map((c) => (
            <ContactRow
              key={c.contact_id}
              c={c}
              busy={busy}
              onRemove={() => void run(async () => { await outboundApi.removeContact(c.contact_id); await load() })}
            />
          ))}
        </ul>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (!canAdd) return
          void run(async () => {
            await outboundApi.addContact({ name: name.trim(), number: number.trim(), opt_in_attested: attested })
            setName("")
            setNumber("")
            setAttested(false)
            await load()
          })
        }}
        className="space-y-2 rounded-xl bg-white/[0.03] px-3 py-3"
      >
        <div className="text-[12.5px] text-white/85">Add a contact</div>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" aria-label="Contact name" maxLength={120} className={`w-full ${fieldClass}`} />
        <input value={number} onChange={(e) => setNumber(e.target.value)} placeholder="WhatsApp number, e.g. +62 812 3456 7890" aria-label="Contact WhatsApp number" inputMode="tel" className={`w-full ${fieldClass}`} />
        <label className="flex items-start gap-2 text-[12px] leading-snug text-white/70">
          <input type="checkbox" checked={attested} onChange={(e) => setAttested(e.target.checked)} className="mt-0.5" />
          <span>This person agreed to receive messages from my agent. I’m responsible for that statement, and it is recorded.</span>
        </label>
        <Button tone="primary" type="submit" disabled={!canAdd}>
          {busy ? "Saving…" : "Add contact"}
        </Button>
      </form>

      <div className="text-[11px] uppercase tracking-wide text-white/40">Agents</div>
      <ul className="space-y-1.5">
        {agents.map((a) => (
          <li key={a.type} className="flex items-center gap-3 rounded-xl border border-line px-3 py-2">
            <div className="min-w-0 flex-1 truncate text-[12.5px] text-white/90">{a.name} · {a.title}</div>
            <GlassSwitch
              size="sm"
              checked={agentOn?.[a.type] === true}
              disabled={busy || agentOn === null}
              aria-label={`Let ${a.name} message contacts`}
              onChange={(next) =>
                void run(async () => {
                  const saved = await outboundApi.setAgent(a.type, next)
                  setAgentOn((m) => ({ ...(m ?? {}), [a.type]: saved }))
                })
              }
            />
          </li>
        ))}
      </ul>

      <div className="text-[11px] uppercase tracking-wide text-white/40">Send history</div>
      {logFailed ? (
        <div className="text-[12px] text-white/45">Could not load the history. Try again later.</div>
      ) : log === null ? (
        <div className="h-12 animate-pulse rounded-xl bg-white/[0.03]" />
      ) : log.length === 0 ? (
        <div className="text-[12px] text-white/45">Nothing yet. Sends and refusals will show here, without the message text.</div>
      ) : (
        <ul className="space-y-1">
          {log.map((e) => (
            <li key={e.id} className="flex items-center gap-2 text-[11.5px] text-white/60">
              <span className={`shrink-0 rounded-full px-2 py-0.5 ${LOG_TONE[e.status] ?? "bg-white/[0.06] text-white/55"}`}>{LOG_LABEL[e.status] ?? e.status}</span>
              <span className="min-w-0 flex-1 truncate">{e.contact_name ?? "Deleted contact"}{e.code ? ` · ${e.code}` : ""}</span>
              <span className="shrink-0 text-white/35">{new Date(e.created_at).toLocaleString()}</span>
            </li>
          ))}
        </ul>
      )}

      {canPause && (
        <div className="space-y-2 rounded-xl border border-rose-400/20 bg-rose-400/[0.05] px-3 py-3">
          <div className="text-[12.5px] text-white/90">Kill switch (staff)</div>
          <div className="text-[11.5px] leading-relaxed text-white/60">
            Stops agent messages to contacts for every account on the shared number, until resumed. Replies inside a chat are not affected. {paused === null ? "" : paused.paused ? "Outbound is paused." : "Outbound is running."}
          </div>
          <div className="flex gap-2">
            <Button disabled={busy} onClick={() => void run(async () => { await outboundApi.setPaused(true, "Paused from the dashboard"); setPaused({ paused: true, reason: "Paused from the dashboard" }) })}>Pause all outbound</Button>
            <Button disabled={busy} onClick={() => void run(async () => { await outboundApi.setPaused(false); setPaused({ paused: false, reason: null }) })}>Resume</Button>
          </div>
        </div>
      )}
    </div>
  )
}
