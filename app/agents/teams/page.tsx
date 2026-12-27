'use client'

/**
 * Agent Teams (ADR-020): pick agents, name the group, attach it to channels.
 * Agents in a Team discover each other and delegate only within it. Owner-only
 * by construction: the backend scopes every call to the signed-in user.
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import GlassSwitch from '@/components/shared/GlassSwitch'
import { useIosApp } from '@/components/app/IosDock'
import { askConfirm } from '@/lib/askConfirm'
import { AGENT_ROSTER } from '@/lib/agentRoster'
import { collabAuthHeaders } from '@/lib/collabClient'
import { listDeployments } from '@/lib/agentChat'
import {
  attachTeamChannel,
  boundElsewhere,
  createAgentTeam,
  deleteAgentTeam,
  detachTeamChannel,
  listAgentTeams,
  updateAgentTeam,
  type AgentTeam,
  type AgentTeamChannel,
} from '@/lib/agentTeams'

interface ChannelOption {
  kind: AgentTeamChannel['kind']
  ref: string
  label: string
}

const KIND_KEY = { workspace: 'room', telegram: 'telegram' } as const

const flatButton =
  'rounded-lg bg-[#48484f] px-4 py-2 text-[13px] font-medium text-zinc-100 transition-[background-color,transform] duration-150 hover:bg-[#55555d] active:scale-[0.98] disabled:opacity-40'
const cardClass = 'rounded-2xl bg-white/[0.04] p-5'
const labelClass = 'mb-2 text-[12px] font-medium text-white/60'

function AgentChips({
  selected,
  onToggle,
  disabled,
}: {
  selected: string[]
  onToggle: (type: string) => void
  disabled?: boolean
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {AGENT_ROSTER.map((a) => {
        const on = selected.includes(a.type)
        return (
          <button
            key={a.type}
            type="button"
            disabled={disabled}
            aria-pressed={on}
            onClick={() => onToggle(a.type)}
            className={`ios-chip rounded-full px-3 py-1.5 text-[12.5px] transition-colors disabled:opacity-50 ${
              on
                ? 'bg-white/[0.17] text-white'
                : 'bg-white/[0.05] text-white/60 hover:bg-white/[0.09] hover:text-white/85'
            }`}
          >
            {a.name}
            <span className={`ml-1.5 ${on ? 'text-white/60' : 'text-white/40'}`}>{a.title}</span>
          </button>
        )
      })}
    </div>
  )
}

function TeamCard({
  team,
  allTeams,
  options,
  onChange,
  onDeleted,
  onError,
}: {
  team: AgentTeam
  allTeams: AgentTeam[]
  options: ChannelOption[]
  onChange: (t: AgentTeam) => void
  onDeleted: (id: string) => void
  onError: (m: string | null) => void
}) {
  const t = useTranslations('agentTeamsPage')
  const [name, setName] = useState(team.name)
  const [busy, setBusy] = useState(false)

  const run = async (fn: () => Promise<AgentTeam | void>) => {
    setBusy(true)
    onError(null)
    try {
      const next = await fn()
      if (next) onChange(next)
    } catch (e) {
      onError(e instanceof Error ? e.message : t('failed'))
    }
    setBusy(false)
  }

  const taken = useMemo(() => boundElsewhere(allTeams, team.id), [allTeams, team.id])
  const mine = new Set(team.channels.map((c) => `${c.kind}:${c.ref}`))
  const attachable = options.filter((o) => !mine.has(`${o.kind}:${o.ref}`) && !taken.has(`${o.kind}:${o.ref}`))
  const labelFor = (c: AgentTeamChannel) =>
    options.find((o) => o.kind === c.kind && o.ref === c.ref)?.label ?? c.ref

  const toggleAgent = (type: string) => {
    const has = team.agent_types.includes(type)
    const next = has ? team.agent_types.filter((x) => x !== type) : [...team.agent_types, type]
    if (next.length === 0) return onError(t('needAgent'))
    void run(() => updateAgentTeam(team.id, { agent_types: next }))
  }

  return (
    <section className={cardClass}>
      <div className="flex items-center gap-3">
        <input
          value={name}
          maxLength={80}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => {
            const trimmed = name.trim()
            if (!trimmed) return setName(team.name)
            if (trimmed !== team.name) void run(() => updateAgentTeam(team.id, { name: trimmed }))
          }}
          aria-label={t('nameLabel')}
          className="-ml-2 min-w-0 flex-1 rounded-lg bg-transparent px-2 py-1 text-[15px] font-medium text-white/90 outline-none focus:bg-white/[0.06]"
        />
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            if (!(await askConfirm(t('deleteConfirm', { name: team.name }), { yes: t('delete'), no: t('cancel') }))) return
            void run(async () => {
              await deleteAgentTeam(team.id)
              onDeleted(team.id)
            })
          }}
          className="ios-tap -mr-3 rounded-lg px-3 py-1.5 text-[12px] text-red-300/80 transition-colors hover:bg-white/[0.07] hover:text-red-300 disabled:opacity-50"
        >
          {t('delete')}
        </button>
      </div>

      <div className="mt-4">
        <div className={labelClass}>{t('agents')}</div>
        <AgentChips selected={team.agent_types} onToggle={toggleAgent} disabled={busy} />
      </div>

      <div className="mt-5 flex items-center justify-between gap-4">
        <div>
          <div className="text-[13px] text-white/85">{t('isolated')}</div>
          <div className="text-[12px] text-white/50">{t('isolatedHint')}</div>
        </div>
        <GlassSwitch
          size="sm"
          checked={team.isolated}
          disabled={busy}
          aria-label={t('isolated')}
          onChange={(next) => void run(() => updateAgentTeam(team.id, { isolated: next }))}
        />
      </div>

      <div className="mt-5">
        <div className={labelClass}>{t('channels')}</div>
        {team.channels.length === 0 ? (
          <div className="text-[12.5px] text-white/50">{t('noChannels')}</div>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {team.channels.map((c) => (
              <li key={`${c.kind}:${c.ref}`} className="flex items-center gap-2 text-[13px] text-white/75">
                <span className="w-[62px] shrink-0 text-[12px] text-white/50">
                  {t(KIND_KEY[c.kind])}
                </span>
                <span className="min-w-0 flex-1 truncate">{labelFor(c)}</span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void run(() => detachTeamChannel(team.id, c))}
                  className="ios-tap text-[12px] text-white/55 transition-colors hover:text-white disabled:opacity-50"
                >
                  {t('remove')}
                </button>
              </li>
            ))}
          </ul>
        )}
        {attachable.length > 0 && (
          <select
            aria-label={t('attach')}
            disabled={busy}
            value=""
            onChange={(e) => {
              const o = attachable.find((x) => `${x.kind}:${x.ref}` === e.target.value)
              if (o) void run(() => attachTeamChannel(team.id, { kind: o.kind, ref: o.ref }))
            }}
            className="mt-3 cursor-pointer rounded-lg border-0! border-r-[10px]! border-solid! border-r-transparent! bg-[#3a3a40]! px-3 py-2 text-[12.5px] text-white/85 transition-colors hover:bg-[#46464d]!"
          >
            <option value="">{t('attach')}</option>
            {attachable.map((o) => (
              <option key={`${o.kind}:${o.ref}`} value={`${o.kind}:${o.ref}`}>
                {t(KIND_KEY[o.kind])} · {o.label}
              </option>
            ))}
          </select>
        )}
      </div>
    </section>
  )
}

export default function AgentTeamsPage() {
  const t = useTranslations('agentTeamsPage')
  const tNav = useTranslations('agents')
  const ios = useIosApp()
  const [teams, setTeams] = useState<AgentTeam[] | null>(null)
  const [options, setOptions] = useState<ChannelOption[]>([])
  const [error, setError] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const [creating, setCreating] = useState(false)

  const load = useCallback(async () => {
    try {
      setTeams(await listAgentTeams())
      setError(null)
    } catch (e) {
      setTeams((cur) => cur ?? [])
      setError(e instanceof Error ? e.message : t('loadFailed'))
    }
    const opts: ChannelOption[] = []
    try {
      const r = await fetch('/api/workspace/rooms', { headers: collabAuthHeaders(), cache: 'no-store' })
      if (r.ok) {
        const data = (await r.json()) as { rooms?: { id: string; title: string }[] }
        for (const room of data.rooms ?? []) opts.push({ kind: 'workspace', ref: room.id, label: room.title })
      }
    } catch {
      // rooms are optional here
    }
    try {
      for (const d of await listDeployments()) {
        if (d.kind === 'telegram') opts.push({ kind: 'telegram', ref: d.id, label: d.label })
      }
    } catch {
      // chats are optional here
    }
    setOptions(opts)
  }, [t])

  useEffect(() => {
    // Fetch on mount; load() only sets state after its awaits.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load])

  const create = async () => {
    const trimmed = name.trim()
    if (!trimmed || picked.length === 0 || creating) return
    setCreating(true)
    setError(null)
    try {
      const team = await createAgentTeam({ name: trimmed, agent_types: picked })
      setTeams((cur) => [...(cur ?? []), team])
      setName('')
      setPicked([])
    } catch (e) {
      setError(e instanceof Error ? e.message : t('failed'))
    }
    setCreating(false)
  }

  return (
    <div data-ios-screen={ios ? '' : undefined} className="min-h-screen w-full overflow-y-auto bg-[var(--bg-main)] text-white">
      <div
        className={`mx-auto flex w-full max-w-[760px] flex-col ${ios ? 'gap-4 px-5 pb-28' : 'gap-5 px-6 py-8'}`}
        style={ios ? { paddingTop: 'calc(env(safe-area-inset-top, 0px) + 6px)' } : undefined}
      >
        {ios ? (
          <div>
            <Link href="/agents" className="inline-flex min-h-11 items-center gap-1 text-sm text-[#9aabb1]" style={{ textDecoration: 'none' }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M15 5l-7 7 7 7" />
              </svg>
              {tNav('breadcrumb')}
            </Link>
            <div className="text-[24px] font-light tracking-[-0.02em] text-[#f3f5f5]">{t('title')}</div>
          </div>
        ) : (
          <div className="flex items-center gap-2 text-[14px]">
            <Link href="/agents" className="text-white/50 transition-colors hover:text-white">
              {tNav('breadcrumb')}
            </Link>
            <span className="text-white/25">/</span>
            <span className="text-white/90">{t('title')}</span>
          </div>
        )}
        <div className="text-[13.5px] leading-relaxed text-white/60">{t('intro')}</div>

        {error && (
          <div role="alert" className="rounded-xl bg-amber-300/[0.09] px-4 py-2.5 text-[12px] text-amber-200/90">
            {error}
          </div>
        )}

        <section className={cardClass}>
          <div className="mb-3 text-[15px] font-medium text-white/90">{t('newTeam')}</div>
          <input
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('namePlaceholder')}
            aria-label={t('nameLabel')}
            className="mb-4 w-full rounded-lg border border-line bg-transparent px-3 py-2 text-[13px] text-white/85 outline-none focus:border-white/25"
          />
          <AgentChips
            selected={picked}
            onToggle={(type) => setPicked((cur) => (cur.includes(type) ? cur.filter((x) => x !== type) : [...cur, type]))}
          />
          <button
            type="button"
            disabled={!name.trim() || picked.length === 0 || creating}
            onClick={() => void create()}
            className={`mt-5 ${flatButton}`}
          >
            {creating ? t('creating') : t('create')}
          </button>
        </section>

        {teams === null ? (
          <div className="text-[13px] text-white/50">{t('loading')}</div>
        ) : teams.length === 0 ? (
          <div className="text-[13px] text-white/50">{t('empty')}</div>
        ) : (
          teams.map((team) => (
            <TeamCard
              key={team.id}
              team={team}
              allTeams={teams}
              options={options}
              onChange={(next) => setTeams((cur) => (cur ?? []).map((x) => (x.id === next.id ? next : x)))}
              onDeleted={(id) => setTeams((cur) => (cur ?? []).filter((x) => x.id !== id))}
              onError={setError}
            />
          ))
        )}
      </div>
    </div>
  )
}
