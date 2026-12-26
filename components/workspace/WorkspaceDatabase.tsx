"use client"

import { useState, useRef, useEffect, useMemo } from "react"
import * as Y from "yjs"
import { WebsocketProvider } from "y-websocket"
import { Table, Kanban, Plus, GripVertical, Calendar, User, Search, ArrowUpNarrowWide, BookmarkPlus, Trash2, Upload, Download, LayoutTemplate, Zap, Bell, BellOff, ChevronRight, ListChecks, Ban, CornerDownRight } from "lucide-react"
import TaskFilters from "@/components/workspace/TaskFilters"
import { collabAuthHeaders, collabWsParams } from "@/lib/collabClient"
import {
  readCells,
  computeRollups,
  DUE_FILTERS,
  matchesDueFilter,
  parseAutomationRules,
  rowAssignees,
  unlinkedAssignee,
  cleanOwner,
  cleanPersonRef,
  assigneeMirror,
  addedAssignees,
  matchesPeopleFilter,
  cleanPeopleFilter,
  cleanFieldFilters,
  cellPeople,
  matchesPersonCellFilter,
  personCellLimit,
  missingOnDone,
  cleanRuleFieldTarget,
  personKey,
  rowFollowers,
  addFollowers,
  removeFollower,
  hasPerson,
  cleanComment,
  cleanParentId,
  cleanBlockedBy,
  subtaskProgress,
  openBlockers,
  parentProblem,
  blockedByProblem,
  descendantIds,
  blocking,
  MAX_BLOCKED_BY,
  DEFAULT_STATUSES,
  STATUS_GROUPS,
  STATUS_GROUP_LABEL,
  MAX_STATUSES,
  MAX_STATUS_NAME,
  parseStatusDefs,
  statusGroup,
  isClosedStatus,
  isDoneStatus,
  firstStatusOf,
  defaultStatus,
  entersInProgress,
  cleanStatusName,
  renameStatusRefs,
  deleteStatusRefs,
  resolveStatus,
  sortStatusDefs,
  cellsMatchSearch,
  compareFieldCells,
  fieldSortId,
  fieldSortValue,
  isSortableField,
  statusDefsProblem,
  type StatusDefsProblem,
  type StatusRefProps,
  type StatusDef,
  type StatusGroup,
  type TaskComment,
  type FieldDef,
  type CellValue,
  type AutomationRule,
  type PersonRef,
} from "@/lib/workspaceDbModel"
import { AGENT_ROSTER } from "@/lib/agentRoster"
import { CSV_BUILTIN_COLUMNS, MAX_CSV_IMPORT_ROWS, csvRowCells, csvUnguard, exportRowsCsv, fieldColumns, parseCsv, resolveCsvPerson } from "@/lib/workspaceCsv"
import { AvatarStack, PeoplePicker, PersonAvatar, nameOf, namesOf, type TaskAgent, type TaskPerson } from "@/components/workspace/TaskPeople"
import { CommentComposer, CommentText, TaskActivity } from "@/components/workspace/TaskComments"
import { TaskStatuses } from "@/components/workspace/TaskStatuses"
import { TaskRowPicker } from "@/components/workspace/TaskRowPicker"

type RowComment = TaskComment
type Row = {
  id: string
  title: string
  status: string
  priority: "Low" | "Med" | "High"
  /** Display mirror of `assignees` (legacy rows: the old free text). */
  assignee: string
  assignees: PersonRef[]
  owner: PersonRef | null
  createdBy: PersonRef | null
  createdAt: string
  /** Who hears about changes (creator, owner, assignees, commenters, @mentioned). */
  followers: PersonRef[]
  /** Sub-task of this row (same doc, one level deep); null = top level. */
  parentId: string | null
  /** Rows that must be Done first (same doc, max 20). */
  blockedBy: string[]
  start: string
  due: string
  description: string
  comments: RowComment[]
  cells: Record<string, CellValue>
  /** Read-only: legacy assignee text not linked to anyone (never written). */
  unlinked: string
}

const PRIORITIES = ["Low", "Med", "High"] as const

/** Person ref for a board column / lane / filter key (`user:<id>` / `agent:<type>`). */
function refFromKey(key: string, people: TaskPerson[]): PersonRef | null {
  if (key.startsWith("agent:")) return cleanPersonRef({ kind: "agent", type: key.slice(6) })
  if (key.startsWith("user:")) {
    const id = key.slice(5)
    return cleanPersonRef({ kind: "user", id, name: people.find((p) => p.id === id)?.name ?? "" })
  }
  return null
}

/** Statuses are colored by their group (rename keeps the color, regroup recolors). */
const GROUP_STYLE: Record<StatusGroup, { dot: string; pill: string; hex: string }> = {
  todo: { dot: "bg-white/40", pill: "bg-white/[0.06] text-white/50 border-white/10", hex: "#6b7280" },
  in_progress: { dot: "bg-amber-400", pill: "bg-amber-500/10 text-amber-300 border-amber-500/20", hex: "#f59e0b" },
  done: { dot: "bg-emerald-400", pill: "bg-emerald-500/10 text-emerald-300 border-emerald-500/20", hex: "#10b981" },
  canceled: { dot: "bg-red-400/60", pill: "bg-red-500/[0.06] text-red-300/70 border-red-500/15", hex: "#b45454" },
}

const STATUS_PROBLEM_TEXT: Record<StatusDefsProblem, string> = {
  shape: "Couldn't read the status list.",
  empty_name: "A status needs a name.",
  duplicate: "Two statuses can't share a name.",
  bad_group: "Pick a group for every status.",
  too_many: `A room can have up to 12 statuses.`,
  no_todo: "Keep at least one status in To do.",
  no_done: "Keep at least one status in Done.",
}

function uid() {
  return Math.random().toString(36).slice(2, 8)
}

function yMapFromRow(r: Row): Y.Map<unknown> {
  const m = new Y.Map<unknown>()
  for (const [k, v] of Object.entries(r)) {
    if (k === "unlinked") continue
    // No typed assignees but legacy text (e.g. a template): leave `assignees`
    // unset so the text still reads as an unlinked assignee.
    if (k === "assignees" && r.assignees.length === 0 && r.assignee) continue
    m.set(k, v)
  }
  if (!m.has("cells")) m.set("cells", {})
  return m
}

function toRows(arr: Y.Array<Y.Map<unknown>>): Row[] {
  return arr.toArray().map((m) => {
    const rawComments = m.get("comments")
    let comments: RowComment[] = []
    if (Array.isArray(rawComments)) {
      comments = (rawComments as unknown[]).map(cleanComment).filter((c): c is RowComment => !!c).slice(0, 100)
    }
    const assignees = rowAssignees(m.get("assignees"), m.get("assignee"))
    const owner = cleanOwner(m.get("owner"))
    const createdBy = cleanPersonRef(m.get("createdBy"))
    const id = (m.get("id") as string) ?? uid()
    return {
      id,
      title: (m.get("title") as string) ?? "",
      status: (m.get("status") as string) ?? "Todo",
      priority: (m.get("priority") as Row["priority"]) ?? "Med",
      assignee: (m.get("assignee") as string) ?? "",
      assignees,
      owner,
      createdBy,
      createdAt: (m.get("createdAt") as string) ?? "",
      followers: rowFollowers(m.get("followers"), { createdBy, owner, assignees }),
      unlinked: unlinkedAssignee(m.get("assignees"), m.get("assignee")),
      parentId: cleanParentId(m.get("parentId")),
      blockedBy: cleanBlockedBy(m.get("blockedBy"), id),
      start: (m.get("start") as string) ?? "",
      due: (m.get("due") as string) ?? "",
      description: (m.get("description") as string) ?? "",
      comments,
      cells: readCells(m.get("cells")),
    }
  })
}

/** Inline editor for one custom-field cell (table + drawer share it). */
function CellEditor({
  def,
  value,
  readOnly,
  onChange,
  relationRows,
  onEnsureRelationRows,
  people = [],
  agents = [],
}: {
  def: FieldDef
  value: CellValue | undefined
  readOnly: boolean
  onChange: (v: CellValue | undefined) => void
  relationRows?: Array<{ id: string; title: string; status: string }>
  onEnsureRelationRows?: () => void
  /** Person fields: the room's people + invited agents for the picker. */
  people?: TaskPerson[]
  agents?: TaskAgent[]
}) {
  const str = typeof value === "string" ? value : ""
  if (def.type === "person") {
    const list = cellPeople(value)
    return (
      <PeoplePicker
        value={list}
        onChange={(next) => onChange(next.length ? next : undefined)}
        people={people}
        agents={agents}
        readOnly={readOnly}
        max={personCellLimit(def)}
        single={!!def.single}
        dialogLabel={`Choose ${def.name}`}
        countNoun="picked"
        title={list.length ? `${def.name}: ${namesOf(list, people)}` : readOnly ? def.name : `Set ${def.name}`}
        className="flex min-h-[24px] max-w-full items-center gap-1.5 rounded-full text-left disabled:cursor-default"
      >
        {list.length > 0 ? (
          <>
            <AvatarStack list={list} people={people} size={20} />
            {list.length === 1 && <span className="min-w-0 truncate text-[12px] text-white/60">{nameOf(list[0], people)}</span>}
          </>
        ) : (
          <span className="text-[12px] text-white/25">{readOnly ? "—" : "Pick…"}</span>
        )}
      </PeoplePicker>
    )
  }
  if (def.type === "relation") {
    const linked = Array.isArray(value) ? value.filter((x): x is string => typeof x === "string") : []
    const titleOf = (id: string) => relationRows?.find((r) => r.id === id)?.title || id
    return (
      <span className="flex min-w-0 flex-col gap-1" onFocus={onEnsureRelationRows} onClick={onEnsureRelationRows}>
        {linked.length === 0 ? (
          <span className="text-[12px] text-white/25">{readOnly ? "—" : "Pick rows…"}</span>
        ) : (
          linked.map((id) => (
            <span key={id} className="group/rel inline-flex max-w-full items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[11px] text-white/70">
              <span className="min-w-0 flex-1 truncate">{titleOf(id)}</span>
              {!readOnly && (
                <button
                  onClick={() => onChange(linked.filter((x) => x !== id).length ? linked.filter((x) => x !== id) : undefined)}
                  title="Unlink"
                  className="shrink-0 rounded text-white/25 opacity-0 hover:text-red-300 group-hover/rel:opacity-100"
                >
                  ✕
                </button>
              )}
            </span>
          ))
        )}
        {!readOnly && relationRows && relationRows.length > 0 && (
          <select
            value=""
            onChange={(e) => {
              const id = e.target.value
              if (id && !linked.includes(id)) onChange([...linked, id].slice(0, 50))
              e.target.selectedIndex = 0
            }}
            className="w-full rounded-full border border-dashed border-white/15 bg-transparent px-2 py-1 text-[11px] text-white/50 outline-none"
            title={def.targetDocId ? `Link rows from ${def.targetDocId}` : "Link rows"}
          >
            <option value="">+ Link…</option>
            {relationRows
              .filter((r) => !linked.includes(r.id))
              .slice(0, 50)
              .map((r) => (
                <option key={r.id} value={r.id}>{r.title || "Untitled"}</option>
              ))}
          </select>
        )}
      </span>
    )
  }
  if (def.type === "rollup") {
    if (typeof value !== "number") {
      return <span className="text-[12px] text-white/25">—</span>
    }
    if (def.rollupOp === "donePct") {
      return (
        <span className="flex min-w-[90px] items-center gap-1.5" title={`${value}% done`}>
          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.08]">
            <span className="block h-full rounded-full bg-emerald-400" style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
          </span>
          <span className="text-[11px] font-medium text-white/60">{value}%</span>
        </span>
      )
    }
    return <span className="text-[13px] font-medium tabular-nums text-white/75">{value}</span>
  }
  if (def.type === "checkbox") {
    return (
      <input
        type="checkbox"
        checked={value === true}
        disabled={readOnly}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 rounded border border-white/20 bg-transparent accent-white disabled:opacity-50"
      />
    )
  }
  if (def.type === "select") {
    return (
      <select
        value={str}
        disabled={readOnly}
        onChange={(e) => onChange(e.target.value || undefined)}
        className="max-w-full rounded-full border bg-surface-2 px-2.5 py-1 text-[12px] text-white/70 outline-none disabled:opacity-60"
      >
        <option value="">—</option>
        {def.options.map((o) => (
          <option key={o} value={o}>{o}</option>
        ))}
      </select>
    )
  }
  if (def.type === "multi") {
    const cur = Array.isArray(value) ? value.filter((x): x is string => typeof x === "string") : []
    const toggle = (o: string) => {
      const next = cur.includes(o) ? cur.filter((x) => x !== o) : [...cur, o]
      onChange(next.length ? next : undefined)
    }
    return (
      <span className="flex flex-wrap gap-1">
        {def.options.map((o) => {
          const on = cur.includes(o)
          return (
            <button
              key={o}
              disabled={readOnly}
              onClick={() => toggle(o)}
              className={`rounded-full border px-2 py-0.5 text-[11px] disabled:opacity-50 ${on ? "border-white/40 bg-white/[0.12] text-white/85" : "border-white/10 bg-transparent text-white/40 hover:text-white/70"}`}
            >
              {o}
            </button>
          )
        })}
        {def.options.length === 0 && <span className="text-[11px] text-white/25">no options</span>}
      </span>
    )
  }
  if (def.type === "number") {
    return (
      <input
        type="number"
        value={typeof value === "number" ? value : ""}
        disabled={readOnly}
        onChange={(e) => {
          const t = e.target.value
          onChange(t === "" ? undefined : Number(t))
        }}
        placeholder="—"
        className="w-full bg-transparent text-[13px] text-white/70 placeholder:text-white/25 outline-none disabled:opacity-60"
      />
    )
  }
  if (def.type === "date") {
    return (
      <input
        type="date"
        value={str}
        disabled={readOnly}
        onChange={(e) => onChange(e.target.value || undefined)}
        className="bg-transparent text-[13px] text-white/60 outline-none disabled:opacity-60"
      />
    )
  }
  if (def.type === "url") {
    return (
      <span className="flex min-w-0 items-center gap-1.5">
        <input
          value={str}
          disabled={readOnly}
          onChange={(e) => onChange(e.target.value.trim() ? e.target.value.slice(0, 500) : undefined)}
          placeholder="https://…"
          className="w-full min-w-0 bg-transparent text-[13px] text-white/60 placeholder:text-white/25 outline-none disabled:opacity-60"
        />
        {str && (
          <a href={str} target="_blank" rel="noreferrer" title="Open link" className="shrink-0 text-[12px] text-white/35 hover:text-white/70">↗</a>
        )}
      </span>
    )
  }
  return (
    <input
      value={str}
      disabled={readOnly}
      onChange={(e) => onChange(e.target.value ? e.target.value.slice(0, 500) : undefined)}
      placeholder="—"
      className="w-full bg-transparent text-[13px] text-white/60 placeholder:text-white/25 outline-none disabled:opacity-60"
    />
  )
}

function PriorityPill({ p }: { p: Row["priority"] }) {  const cls =
    p === "High"
      ? "bg-red-500/10 text-red-300 border-red-500/20"
      : p === "Med"
        ? "bg-amber-500/10 text-amber-300 border-amber-500/20"
        : "bg-white/[0.06] text-white/45 border-white/10"
  return <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${cls}`}>{p}</span>
}

function isOverdue(r: Row, statuses: readonly StatusDef[]): boolean {
  return !!r.due && !isClosedStatus(statuses, r.status) && r.due < new Date().toISOString().slice(0, 10)
}

/** Comment ids are time-based; kept outside the component so render stays pure. */
function newCommentId(): string {
  return `c-${Date.now().toString(36)}`
}

function newViewId(): string {
  return `view-${Date.now().toString(36)}`
}

function StatusPill({ s, statuses }: { s: string; statuses: readonly StatusDef[] }) {
  const style = GROUP_STYLE[statusGroup(statuses, s)]
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${style.pill}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} />
      {s}
    </span>
  )
}

/** One segment per status group (a room may have a dozen statuses; groups stay readable). */
function DonutByStatus({ rows, statuses }: { rows: Row[]; statuses: readonly StatusDef[] }) {
  const total = rows.length || 1
  const counts: Record<StatusGroup, number> = { todo: 0, in_progress: 0, done: 0, canceled: 0 }
  for (const r of rows) counts[statusGroup(statuses, r.status)]++
  const segments = STATUS_GROUPS.filter((g) => g !== "canceled" || counts.canceled > 0).map((g) => ({
    label: STATUS_GROUP_LABEL[g],
    value: counts[g],
    color: GROUP_STYLE[g].hex,
  }))
  const r = 32
  const C = 2 * Math.PI * r
  // Each segment starts where the previous ones end (computed before render).
  const starts = segments.map((_, i) => segments.slice(0, i).reduce((sum, x) => sum + x.value / total, 0))
  return (
    <div className="flex items-center gap-4">
      <svg width={88} height={88} viewBox="0 0 88 88" className="shrink-0">
        <circle cx={44} cy={44} r={r} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth={12} />
        {segments.map((s, i) => {
          const len = total ? (s.value / total) * C : 0
          const dash = `${len} ${C - len}`
          const offset = -starts[i] * C
          return <circle key={s.label} cx={44} cy={44} r={r} fill="none" stroke={s.color} strokeWidth={12} strokeDasharray={dash} strokeDashoffset={offset} strokeLinecap="round" transform="rotate(-90 44 44)" opacity={s.value ? 1 : 0.15} />
        })}
        <text x={44} y={44} textAnchor="middle" dy="0.35em" fontSize={14} fontWeight={700} fill="rgba(255,255,255,0.85)">{rows.length}</text>
      </svg>
      <div className="flex flex-col gap-1.5">
        {segments.map((s) => (
          <span key={s.label} className="inline-flex items-center gap-2 text-[11px] text-white/60">
            <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />
            {s.label} <span className="text-white/30">· {s.value}</span>
          </span>
        ))}
      </div>
    </div>
  )
}

function BarsByPriority({ rows }: { rows: Row[] }) {
  const counts: Record<string, number> = { High: 0, Med: 0, Low: 0 }
  for (const r of rows) counts[r.priority] = (counts[r.priority] ?? 0) + 1
  const max = Math.max(1, ...Object.values(counts))
  const items: Array<{ label: string; value: number; color: string }> = [
    { label: "High", value: counts.High, color: "#ef4444" },
    { label: "Med", value: counts.Med, color: "#f59e0b" },
    { label: "Low", value: counts.Low, color: "rgba(255,255,255,0.45)" },
  ]
  return (
    <div className="flex flex-col gap-2">
      {items.map((it) => (
        <div key={it.label} className="flex items-center gap-2">
          <span className="w-10 text-[11px] text-white/40">{it.label}</span>
          <div className="flex-1 rounded-full bg-white/[0.06] p-0.5">
            <div className="h-2 rounded-full transition-all" style={{ width: `${(it.value / max) * 100}%`, background: it.color }} />
          </div>
          <span className="w-6 text-right text-[11px] text-white/60">{it.value}</span>
        </div>
      ))}
    </div>
  )
}

type SavedView = {
  id: string
  name: string
  kind: "table" | "kanban" | "calendar"
  statusFilter: string
  priorityFilter: string
  q: string
  sortField: string
  sortDir: "asc" | "desc"
  dueFilter?: string
  peopleFilter?: string
  /** Person custom fields: { fieldId: "me" | "unassigned" | person key }. */
  fieldFilters?: Record<string, string>
}

type DbTemplate = {
  id: string
  name: string
  title: string
  status: string
  priority: "Low" | "Med" | "High"
  assignee: string
  start: string
  due: string
  description: string
}

// Built-in starter templates for the gallery (stateless — always available).
const BUILT_IN_TEMPLATES: DbTemplate[] = [
  { id: "builtin-bug", name: "Bug report", title: "", status: "Todo", priority: "High", assignee: "", start: "", due: "", description: "Steps to reproduce:\n1. \n2. \n\nExpected:\n\nActual:" },
  { id: "builtin-sprint", name: "Sprint task", title: "", status: "Todo", priority: "Med", assignee: "", start: "", due: "", description: "Goal:\n\nAcceptance criteria:\n- " },
  { id: "builtin-action", name: "Meeting action", title: "", status: "Todo", priority: "Med", assignee: "", start: "", due: "", description: "Context:\n\nOwner:\n\nDeadline:" },
  { id: "builtin-spike", name: "Research spike", title: "", status: "Todo", priority: "Low", assignee: "", start: "", due: "", description: "Question:\n\nTimebox:\n\nFindings:\n" },
]

export default function WorkspaceDatabase({
  docId,
  readOnly = false,
  people = [],
  agents = [],
  selfId = null,
  initialTaskId = null,
}: {
  docId: string
  readOnly?: boolean
  /** Room members (owner first) — assignee/owner pickers and name lookup. */
  people?: TaskPerson[]
  /** Agents invited to the room — assignable next to people. */
  agents?: TaskAgent[]
  /** The viewer's user id — "Me" filter and created-by/owner on new tasks. */
  selfId?: string | null
  /** Open this task's drawer on load (inbox links: ?tab=tasks&task=<id>). */
  initialTaskId?: string | null
}) {
  const docRef = useRef<Y.Doc | null>(null)
  const yRowsRef = useRef<Y.Array<Y.Map<unknown>> | null>(null)
  const [rows, setRows] = useState<Row[]>([])
  const [view, setView] = useState<"table" | "kanban" | "calendar">("table")
  const [statusFilter, setStatusFilter] = useState<string>("All")
  const [priorityFilter, setPriorityFilter] = useState<string>("All")
  const [dueFilter, setDueFilter] = useState<string>("All")
  const [hideEmpty, setHideEmpty] = useState(false)
  const [q, setQ] = useState("")
  const [sortField, setSortField] = useState<string>("title")
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc")
  const [savedViews, setSavedViews] = useState<SavedView[]>([])
  const [activeViewId, setActiveViewId] = useState<string | null>(null)
  const [viewsLoaded, setViewsLoaded] = useState(false)
  const [savingView, setSavingView] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [drawerTab, setDrawerTab] = useState<"comments" | "activity">("comments")
  // Bumped after an event lands so the Activity tab refetches.
  const [activityTick, setActivityTick] = useState(0)
  const [ready, setReady] = useState(false)
  // Kanban depth: per-column WIP limits (persisted in pg props.dbWip) +
  // inline quick-add with the column's status (the old footer button always
  // created Todo rows, even inside Done).
  const [wip, setWip] = useState<Record<string, number>>({})
  const [quickStatus, setQuickStatus] = useState<string | null>(null)
  const [quickTitle, setQuickTitle] = useState("")
  // Board grouping: status (default kanban) | assignee (workload) | priority.
  // Session-only; saved views keep controlling filters/sort.
  const [groupBy, setGroupBy] = useState<"status" | "assignee" | "priority">("status")
  // People filter: "All" | "me" | "unassigned" | person key (saved in views).
  const [peopleFilter, setPeopleFilter] = useState<string>("All")
  // One filter per person custom field (saved in views as fieldFilters).
  const [fieldFilters, setFieldFilters] = useState<Record<string, string>>({})
  // Swimlanes (status board only): second dimension splitting columns into lanes.
  const [laneBy, setLaneBy] = useState<"none" | "assignee" | "priority">("none")
  const [quickLane, setQuickLane] = useState<string | null>(null)
  // CSV import (via REST so WIP limits + activity apply per row).
  const [importing, setImporting] = useState(false)
  const importRef = useRef<HTMLInputElement | null>(null)
  // Transient action notice (WIP blocks, import summary). Auto-clears.
  const [notice, setNotice] = useState<string | null>(null)
  // Sub-tasks: parents expanded in the table (collapsed by default), the
  // parent waiting for "delete its sub-tasks or keep them", and the drawer's
  // inline "Add sub-task" draft (tied to the row it was typed for).
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const [pendingDelete, setPendingDelete] = useState<string | null>(null)
  const [subDraft, setSubDraft] = useState<{ parentId: string; text: string }>({ parentId: "", text: "" })
  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => setNotice(null), 5000)
    return () => clearTimeout(t)
  }, [notice])
  const readOnlyRef = useRef(readOnly)
  useEffect(() => {
    readOnlyRef.current = readOnly
  }, [readOnly])
  // Load persisted saved views + row templates from pg props.
  const [templates, setTemplates] = useState<DbTemplate[]>([])
  const [showGallery, setShowGallery] = useState(false)
  // Custom fields (Fase 3b): definitions in pg props.dbFields, values in row cells.
  const [fields, setFields] = useState<FieldDef[]>([])
  const personFields = fields.filter((f) => f.type === "person")
  const clearSecondaryFilters = () => {
    setPriorityFilter("All")
    setDueFilter("All")
    setPeopleFilter("All")
    setFieldFilters({})
  }
  // Filters of person fields that still exist (a deleted field's filter is ignored).
  const activeFieldFilters: Record<string, string> = Object.fromEntries(
    personFields.map((f) => [f.id, fieldFilters[f.id] ?? "All"]).filter(([, v]) => v !== "All"),
  )
  const [showFields, setShowFields] = useState(false)
  const [newFieldName, setNewFieldName] = useState("")
  const [newFieldType, setNewFieldType] = useState<FieldDef["type"]>("text")
  const [newFieldOptions, setNewFieldOptions] = useState("")
  const [newFieldTarget, setNewFieldTarget] = useState("")
  const [newFieldRelation, setNewFieldRelation] = useState("")
  const [newFieldOp, setNewFieldOp] = useState<"count" | "donePct" | "sum">("count")
  const [newFieldNumber, setNewFieldNumber] = useState("")
  // Automations (Fase 4e): status-entry rules in pg props.dbAutomations.
  const [automations, setAutomations] = useState<AutomationRule[]>([])
  const [showAutomations, setShowAutomations] = useState(false)
  const [newRuleName, setNewRuleName] = useState("")
  const [newRuleWhen, setNewRuleWhen] = useState("Done")
  // Custom statuses (P2): the room's list in pg props.dbStatuses, each in a
  // fixed group. Rows store the name; logic asks the group.
  const [statuses, setStatuses] = useState<StatusDef[]>(() => DEFAULT_STATUSES.map((d) => ({ ...d })))
  const statusNames = statuses.map((d) => d.name)
  const groupOf = (name: string): StatusGroup => statusGroup(statuses, name)
  const dotOf = (name: string): string => GROUP_STYLE[groupOf(name)].dot
  /** A template's / import's status in this room (unknown → where new tasks start). */
  const toRoomStatus = (name: string): string => resolveStatus(statuses, name) ?? defaultStatus(statuses)

  const [showStatuses, setShowStatuses] = useState(false)
  // Trigger picker: falls back to the first done status if the chosen one was renamed away.
  const ruleWhen = statusNames.includes(newRuleWhen) ? newRuleWhen : (firstStatusOf(statuses, "done") ?? statusNames[0] ?? "")
  const [newRuleAssignee, setNewRuleAssignee] = useState("")
  const [newRuleComment, setNewRuleComment] = useState("")
  const [newRuleMoveTo, setNewRuleMoveTo] = useState("")
  // "Set <person field> to owner / creator / a person" action of a new rule.
  const [newRuleField, setNewRuleField] = useState("")
  const [newRuleFieldTo, setNewRuleFieldTo] = useState("owner")
  const [newFieldSingle, setNewFieldSingle] = useState(false)
  // Target-doc rows for relation pickers (cached per doc; read-gated server-side).
  const [targetRows, setTargetRows] = useState<Record<string, Row[]>>({})
  // …and their rooms' statuses (donePct counts the TARGET room's done group).
  const [targetStatuses, setTargetStatuses] = useState<Record<string, StatusDef[]>>({})
  const targetLoading = useRef<Set<string>>(new Set())

  const ensureTargetRows = (targetDocId: string | undefined) => {
    if (!targetDocId || targetRows[targetDocId] || targetLoading.current.has(targetDocId)) return
    targetLoading.current.add(targetDocId)
    fetch(`/api/workspace/${targetDocId}/database`, { headers: collabAuthHeaders() })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (Array.isArray(j?.rows)) setTargetRows((prev) => ({ ...prev, [targetDocId]: j.rows as Row[] }))
        if (Array.isArray(j?.statuses)) setTargetStatuses((prev) => ({ ...prev, [targetDocId]: parseStatusDefs(j.statuses) }))
      })
      .catch(() => {})
      .finally(() => {
        targetLoading.current.delete(targetDocId)
      })
  }

  // Preload relation targets when fields (or doc) change so pickers show titles.
  useEffect(() => {
    for (const f of fields) {
      if (f.type === "relation" && f.targetDocId) ensureTargetRows(f.targetDocId)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docId, fields])

  // Display rows: stored rows + locally computed rollups (same pure function
  // the server uses, over readable target caches). Ids stable, writes still
  // go through updateRow on stored state.
  // Legacy free-text assignees that name a room member read as that member
  // (display only — nothing is written until someone edits the assignees).
  const peopleRows: Row[] = useMemo(() => {
    if (!rows.some((r) => r.unlinked)) return rows
    return rows.map((r) => {
      if (!r.unlinked) return r
      const t = r.unlinked.toLowerCase()
      const hit = people.find((p) => p.name.toLowerCase() === t || p.id === r.unlinked)
      return hit ? { ...r, assignees: [{ kind: "user", id: hit.id, name: hit.name }], unlinked: "" } : r
    })
  }, [rows, people])

  const displayRows: Row[] = useMemo(() => {
    if (fields.every((f) => f.type !== "rollup")) return peopleRows
    const computed = computeRollups(
      peopleRows,
      fields,
      (id) => targetRows[id] ?? null,
      (id) => targetStatuses[id] ?? DEFAULT_STATUSES,
    )
    if (Object.keys(computed).length === 0) return peopleRows
    // Nulls (unreadable links) are omitted — the cell renders as empty.
    return peopleRows.map((r) => {
      const c = computed[r.id]
      if (!c) return r
      const cells: Row["cells"] = { ...r.cells }
      for (const [k, v] of Object.entries(c)) {
        if (v === null) delete cells[k]
        else cells[k] = v
      }
      return { ...r, cells }
    })
  }, [peopleRows, fields, targetRows, targetStatuses])

  // Drawer row resolves against display rows (local rollups included); all
  // edits address stored state by stable id via updateRow/updateCell.
  const selectedRow = selectedId ? displayRows.find((r) => r.id === selectedId) ?? null : null
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (initialTaskId) setSelectedId(initialTaskId)
  }, [initialTaskId])
  useEffect(() => {
    let alive = true
    fetch(`/api/workspace/${docId}/meta`, { headers: collabAuthHeaders() })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!alive || !j) return
        const props = j.props as Record<string, unknown> | undefined
        const raw = props?.dbViews
        if (Array.isArray(raw)) {
          const cleaned = raw
            .filter((v): v is SavedView => !!v && typeof v === "object" && typeof (v as SavedView).id === "string" && typeof (v as SavedView).name === "string")
            .slice(0, 10) as SavedView[]
          setSavedViews(cleaned)
        }
        const rawTpl = props?.dbTemplates
        if (Array.isArray(rawTpl)) {
          const cleanedTpl = rawTpl
            .filter((t): t is DbTemplate => !!t && typeof t === "object" && typeof (t as DbTemplate).id === "string" && typeof (t as DbTemplate).name === "string")
            .slice(0, 10) as DbTemplate[]
          setTemplates(cleanedTpl)
        }
        const rawWip = props?.dbWip
        if (rawWip && typeof rawWip === "object" && !Array.isArray(rawWip)) {
          const cleanedWip: Record<string, number> = {}
          for (const [k, v] of Object.entries(rawWip as Record<string, unknown>).slice(0, 10)) {
            const n = typeof v === "number" ? Math.floor(v) : parseInt(String(v ?? ""), 10)
            if (k && Number.isFinite(n) && n >= 1 && n <= 50) cleanedWip[k.slice(0, 16)] = n
          }
          setWip(cleanedWip)
        }
        const rawFields = props?.dbFields
        if (Array.isArray(rawFields)) {
          const cleanedFields = rawFields
            .filter(
              (f): f is FieldDef =>
                !!f &&
                typeof f === "object" &&
                typeof (f as FieldDef).id === "string" &&
                typeof (f as FieldDef).name === "string",
            )
            .slice(0, 20)
          setFields(cleanedFields)
        }
        const roomStatuses = parseStatusDefs(props?.dbStatuses)
        setStatuses(roomStatuses)
        setAutomations(parseAutomationRules(props?.dbAutomations, roomStatuses))
        setViewsLoaded(true)
      })
      .catch(() => { if (alive) setViewsLoaded(true) })
    return () => { alive = false }
  }, [docId])

  const persistFields = async (next: FieldDef[]) => {
    setFields(next)
    try {
      await fetch(`/api/workspace/${docId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...collabAuthHeaders() },
        body: JSON.stringify({ props: { dbFields: next } }),
      })
    } catch {}
  }

  const persistAutomations = async (next: AutomationRule[]) => {
    setAutomations(next)
    try {
      await fetch(`/api/workspace/${docId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...collabAuthHeaders() },
        body: JSON.stringify({ props: { dbAutomations: next } }),
      })
    } catch {}
  }

  const addAutomation = () => {
    if (readOnlyRef.current || automations.length >= 20) return
    const name = newRuleName.trim().slice(0, 40)
    if (!name || !statusNames.includes(ruleWhen)) return
    const rule: AutomationRule = { id: `auto-${uid()}`, name, whenStatus: ruleWhen }
    const assignee = newRuleAssignee.trim().slice(0, 100)
    if (assignee) rule.setAssignee = assignee
    const comment = newRuleComment.trim().slice(0, 500)
    if (comment) rule.addComment = comment
    if (newRuleMoveTo && statusNames.includes(newRuleMoveTo) && newRuleMoveTo !== ruleWhen) {
      rule.moveTo = newRuleMoveTo
    }
    const fieldTo = cleanRuleFieldTarget(newRuleFieldTo)
    if (newRuleField && fieldTo && personFields.some((f) => f.id === newRuleField)) rule.setField = { fieldId: newRuleField, to: fieldTo }
    if (rule.setAssignee === undefined && rule.addComment === undefined && rule.moveTo === undefined && rule.setField === undefined) return
    void persistAutomations([...automations, rule])
    setNewRuleName("")
    setNewRuleAssignee("")
    setNewRuleComment("")
    setNewRuleMoveTo("")
    setNewRuleField("")
  }

  const ruleFieldLabel = (a: { fieldId: string; to: string }): string => {
    const name = fields.find((f) => f.id === a.fieldId)?.name ?? "field removed"
    const who = a.to === "owner" ? "owner" : a.to === "creator" ? "creator" : ruleAssigneeLabel(a.to.startsWith("agent:") ? a.to.slice(6) : a.to)
    return `${name} = ${who}`
  }

  const toggleFieldSingle = (fieldId: string) => {
    if (readOnlyRef.current) return
    void persistFields(fields.map((f) => (f.id === fieldId ? (f.single ? { ...f, single: undefined } : { ...f, single: true }) : f)))
  }

  const toggleFieldRequired = (fieldId: string) => {
    if (readOnlyRef.current) return
    void persistFields(fields.map((f) => (f.id === fieldId ? (f.requiredForDone ? { ...f, requiredForDone: undefined } : { ...f, requiredForDone: true }) : f)))
  }

  const ruleAssigneeLabel = (v: string): string => {
    const ref = v.startsWith("user:") ? refFromKey(v, people) : cleanPersonRef({ kind: "agent", type: v })
    return ref ? nameOf(ref, people) : v
  }

  const removeAutomation = (ruleId: string) => {
    if (readOnlyRef.current) return
    void persistAutomations(automations.filter((r) => r.id !== ruleId))
  }

  const addField = () => {
    if (readOnlyRef.current || fields.length >= 20) return
    const name = newFieldName.trim().slice(0, 24)
    if (!name) return
    const options =
      newFieldType === "select" || newFieldType === "multi"
        ? newFieldOptions.split(",").map((o) => o.trim().slice(0, 24)).filter(Boolean).filter((o, i, a) => a.indexOf(o) === i).slice(0, 20)
        : []
    const def: FieldDef = { id: `f-${uid()}`, name, type: newFieldType, options }
    if (newFieldType === "person" && newFieldSingle) def.single = true
    if (newFieldType === "relation") {
      const target = newFieldTarget.trim().replace(/^workspace:(room:|db:)?/, "").slice(0, 64)
      if (!target) return
      def.targetDocId = target
    }
    if (newFieldType === "rollup") {
      const rel = fields.find((f) => f.id === newFieldRelation && f.type === "relation")
      if (!rel || (newFieldOp !== "count" && newFieldOp !== "donePct" && newFieldOp !== "sum")) return
      def.relationFieldId = rel.id
      def.rollupOp = newFieldOp
      if (newFieldOp === "sum") {
        const numField = newFieldNumber.trim().slice(0, 16)
        if (!numField) return
        def.rollupFieldId = numField
      }
    }
    void persistFields([...fields, def])
    setNewFieldSingle(false)
    setNewFieldName("")
    setNewFieldOptions("")
    setNewFieldTarget("")
    setNewFieldRelation("")
    setNewFieldNumber("")
  }

  const removeField = (fieldId: string) => {
    if (readOnlyRef.current) return
    void persistFields(fields.filter((f) => f.id !== fieldId))
  }

  const updateCell = (rowId: string, fieldId: string, value: CellValue | undefined) => {
    if (readOnlyRef.current) return
    const row = rows.find((r) => r.id === rowId)
    if (!row) return
    const cells = { ...row.cells }
    if (value === undefined) delete cells[fieldId]
    else cells[fieldId] = value
    // People newly set on a person field follow the task and hear about it.
    const def = fields.find((f) => f.id === fieldId)
    const added = def?.type === "person" ? addedAssignees(cellPeople(row.cells[fieldId]), cellPeople(value)) : []
    updateRow(rowId, { cells, ...(added.length > 0 ? { followers: addFollowers(row.followers, added) } : {}) })
    if (added.length > 0) postEvent(rowId, { kind: "field", fieldId, from: cellPeople(row.cells[fieldId]) })
  }

  const persistTemplates = async (next: DbTemplate[]) => {
    setTemplates(next)
    try {
      await fetch(`/api/workspace/${docId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...collabAuthHeaders() },
        body: JSON.stringify({ props: { dbTemplates: next } }),
      })
    } catch {}
  }

  const applyTemplate = (tpl: DbTemplate) => {
    if (readOnlyRef.current) return
    const yRows = yRowsRef.current
    const doc = docRef.current
    if (!yRows || !doc) return
    // Template assignee is text: an agent name becomes typed, other text stays unlinked.
    const typed = rowAssignees(undefined, tpl.assignee)
    const r = blankRow({
      title: tpl.title,
      status: toRoomStatus(tpl.status),
      priority: tpl.priority,
      assignees: typed,
      assignee: typed.length > 0 ? assigneeMirror(typed) : tpl.assignee,
      start: tpl.start ?? "",
      due: tpl.due,
      description: tpl.description,
    })
    doc.transact(() => yRows.push([yMapFromRow(r)]), "user")
    notifyAssigned(r.id, typed)
    postEvent(r.id, { kind: "created" })
  }

  const persistViews = async (next: SavedView[]) => {
    setSavedViews(next)
    try {
      await fetch(`/api/workspace/${docId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...collabAuthHeaders() },
        body: JSON.stringify({ props: { dbViews: next } }),
      })
    } catch {}
  }

  const persistWip = async (next: Record<string, number>) => {
    setWip(next)
    try {
      await fetch(`/api/workspace/${docId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...collabAuthHeaders() },
        body: JSON.stringify({ props: { dbWip: next } }),
      })
    } catch {}
  }

  /** Status options for a select: the room's, plus the row's own if the room no longer lists it. */
  const statusOptions = (current: string): string[] =>
    current && !statusNames.includes(current) ? [...statusNames, current] : statusNames

  /**
   * Save the room's statuses plus the follow-up keys a rename / delete
   * touched (WIP, automations, views, templates) in ONE props patch.
   * Returns an error message, or null when it was accepted.
   */
  const saveStatuses = async (next: StatusDef[], extra: StatusRefProps = {}): Promise<string | null> => {
    const why = statusDefsProblem(next)
    if (why) return STATUS_PROBLEM_TEXT[why]
    setStatuses(sortStatusDefs(next))
    if (extra.dbWip) setWip(extra.dbWip)
    if (extra.dbAutomations) setAutomations(extra.dbAutomations)
    if (extra.dbViews) setSavedViews(extra.dbViews as SavedView[])
    if (extra.dbTemplates) setTemplates(extra.dbTemplates as DbTemplate[])
    try {
      const res = await fetch(`/api/workspace/${docId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...collabAuthHeaders() },
        body: JSON.stringify({ props: { dbStatuses: next, ...extra } }),
      })
      if (!res.ok) return "Couldn't save statuses — reload and try again."
    } catch {
      return "Couldn't save statuses — check your connection."
    }
    return null
  }

  /** Rows in status `from` move to `to` (Yjs, one transaction). Returns how many moved. */
  const moveRowsStatus = (from: string, to: string): number => {
    const yRows = yRowsRef.current
    const doc = docRef.current
    if (!yRows || !doc) return 0
    let n = 0
    doc.transact(() => {
      for (const m of yRows.toArray()) {
        if ((m.get("status") as string) === from) {
          m.set("status", to)
          n++
        }
      }
    }, agentOrigin())
    return n
  }

  const statusRefProps = (): StatusRefProps => ({ dbWip: wip, dbAutomations: automations, dbViews: savedViews, dbTemplates: templates })

  const renameStatus = async (from: string, raw: string): Promise<string | null> => {
    if (readOnlyRef.current) return null
    const to = cleanStatusName(raw)
    if (!to || to === from) return null
    if (statuses.some((d) => d.name !== from && d.name.toLowerCase() === to.toLowerCase())) return `“${to}” already exists.`
    const next = statuses.map((d) => (d.name === from ? { ...d, name: to } : d))
    const err = await saveStatuses(next, renameStatusRefs(statusRefProps(), from, to))
    if (err) return err
    moveRowsStatus(from, to)
    if (statusFilter === from) setStatusFilter(to)
    if (newRuleWhen === from) setNewRuleWhen(to)
    if (newRuleMoveTo === from) setNewRuleMoveTo(to)
    return null
  }

  const regroupStatus = (name: string, group: StatusGroup): Promise<string | null> => {
    if (readOnlyRef.current) return Promise.resolve(null)
    // Lands at the end of its new group.
    const rest = statuses.filter((d) => d.name !== name)
    return saveStatuses([...rest, { name, group }])
  }

  /** Swap with the neighbour in the same group (dir -1 = up, 1 = down). */
  const nudgeStatus = (name: string, dir: -1 | 1) => {
    if (readOnlyRef.current) return
    const i = statuses.findIndex((d) => d.name === name)
    const j = i + dir
    if (i < 0 || j < 0 || j >= statuses.length || statuses[j].group !== statuses[i].group) return
    const next = [...statuses]
    ;[next[i], next[j]] = [next[j], next[i]]
    void saveStatuses(next)
  }

  const addStatus = async (raw: string, group: StatusGroup): Promise<string | null> => {
    if (readOnlyRef.current) return null
    const name = cleanStatusName(raw)
    if (!name) return null
    if (statuses.length >= MAX_STATUSES) return `A room can have up to ${MAX_STATUSES} statuses.`
    if (statuses.some((d) => d.name.toLowerCase() === name.toLowerCase())) return `“${name}” already exists.`
    return saveStatuses([...statuses, { name, group }])
  }

  const deleteStatus = async (name: string, moveTo: string): Promise<string | null> => {
    if (readOnlyRef.current) return null
    if (!statusNames.includes(moveTo) || moveTo === name) return "Pick where its tasks go."
    const next = statuses.filter((d) => d.name !== name)
    const err = await saveStatuses(next, deleteStatusRefs(statusRefProps(), name, moveTo))
    if (err) return err
    const moved = moveRowsStatus(name, moveTo)
    if (statusFilter === name) setStatusFilter("All")
    if (newRuleWhen === name) setNewRuleWhen(moveTo)
    if (newRuleMoveTo === name) setNewRuleMoveTo("")
    if (moved > 0) setNotice(`Deleted “${name}” — moved ${moved} task${moved === 1 ? "" : "s"} to ${moveTo}.`)
    return null
  }

  const editWipLimit = (status: string) => {
    if (readOnlyRef.current) return
    const cur = wip[status]
    const ans = window.prompt(`WIP limit for ${status} (1–50, empty = none)`, cur ? String(cur) : "")
    if (ans === null) return
    const next = { ...wip }
    if (!ans.trim()) {
      delete next[status]
    } else {
      const n = parseInt(ans.trim(), 10)
      if (!Number.isFinite(n) || n < 1 || n > 50) return
      next[status] = n
    }
    void persistWip(next)
  }

  const applyView = (v: SavedView) => {
    setActiveViewId(v.id)
    setView(v.kind)
    setStatusFilter(v.statusFilter)
    setPriorityFilter(v.priorityFilter)
    setQ(v.q)
    setSortField(v.sortField)
    setSortDir(v.sortDir)
    setDueFilter(typeof v.dueFilter === "string" && (DUE_FILTERS as string[]).includes(v.dueFilter) ? v.dueFilter : "All")
    setPeopleFilter(cleanPeopleFilter(v.peopleFilter))
    setFieldFilters(cleanFieldFilters(v.fieldFilters))
  }

  const saveCurrentAsView = async () => {
    if (savingView || readOnly) return
    const name = window.prompt("View name", `View ${savedViews.length + 1}`)
    if (!name || !name.trim()) return
    setSavingView(true)
    const next: SavedView = {
      id: newViewId(),
      name: name.trim().slice(0, 24),
      kind: view,
      statusFilter,
      priorityFilter,
      q: q.slice(0, 64),
      sortField,
      sortDir,
      dueFilter,
      peopleFilter,
      ...(Object.keys(activeFieldFilters).length ? { fieldFilters: activeFieldFilters } : {}),
    }
    await persistViews([...savedViews, next])
    setActiveViewId(next.id)
    setSavingView(false)
  }

  const deleteView = async (id: string) => {
    if (readOnly) return
    const next = savedViews.filter((v) => v.id !== id)
    await persistViews(next)
    if (activeViewId === id) setActiveViewId(null)
  }

  // v2: POC-era cached updates were stale demo text; server is source of truth
  const storageKey = `aivory:workspace:db:v2:${docId}`
  const agentOrigin = () => (typeof window !== "undefined" ? (localStorage.getItem("aivory:agentType") || "user") : "user")

  useEffect(() => {
    const doc = new Y.Doc()
    const yRows = doc.getArray<Y.Map<unknown>>("database")
    docRef.current = doc
    yRowsRef.current = yRows
    let alive = true
    let putTimer: ReturnType<typeof setTimeout> | null = null
    // Same storm discipline as the page editor: incremental diffs off the
    // last ACKed state vector (server merges), at most one timer + one
    // in-flight PUT, trailing flush for mid-flight edits.
    let putInFlight = false
    let putDirty = false
    let lastSV: Uint8Array | null = null
    let putCount = 0

    const saved = localStorage.getItem(storageKey)
    if (saved) {
      try {
        Y.applyUpdate(doc, Uint8Array.from(JSON.parse(saved) as number[]))
      } catch {}
    }

    const runPut = () => {
      putTimer = null
      if (!alive || putInFlight) return
      putCount++
      const wantFull = !lastSV || putCount % 25 === 0
      let body: Uint8Array
      try {
        body = wantFull ? Y.encodeStateAsUpdate(doc) : Y.encodeStateAsUpdate(doc, lastSV!)
      } catch {
        return
      }
      if (!wantFull && body.byteLength <= 32) return
      putInFlight = true
      putDirty = false
      fetch(`/api/workspace/${docId}/doc`, { method: "PUT", headers: { "Content-Type": "application/octet-stream", ...collabAuthHeaders() }, body: body as unknown as BodyInit })
        .then((r) => {
          if (!alive) return
          if (r.ok) {
            try {
              lastSV = Y.encodeStateVector(doc)
            } catch {}
          } else if (r.status === 400) {
            lastSV = null
          }
        })
        .catch(() => {})
        .finally(() => {
          putInFlight = false
          if (alive && putDirty) schedulePut()
        })
    }

    const schedulePut = () => {
      if (readOnlyRef.current) return
      putDirty = true
      if (putTimer || putInFlight) return
      putTimer = setTimeout(runPut, 2000)
    }

    const obs = () => {
      if (!alive) return
      setRows(toRows(yRows))
      try {
        const upd = Y.encodeStateAsUpdate(doc)
        localStorage.setItem(storageKey, JSON.stringify(Array.from(upd)))
      } catch {}
      schedulePut()
    }
    // Deep observation: card moves / drawer edits / comments all mutate
    // NESTED row maps (m.set), which a shallow array observe never fires
    // for — the board then neither re-renders nor schedules its persist
    // PUT (the "drop doesn't move the card" bug). Every Yjs mutation must
    // flow to the UI.
    yRows.observeDeep(obs)

    // databases start empty — never seed demo rows; server is the source of truth
    fetch(`/api/workspace/${docId}/doc`, { headers: collabAuthHeaders() })
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .then((buf) => {
        if (!alive) return
        if (buf && buf.byteLength > 0) Y.applyUpdate(doc, new Uint8Array(buf))
        setRows(toRows(yRows))
        setReady(true)
      })
      .catch(() => {
        if (!alive) return
        setRows(toRows(yRows))
        setReady(true)
      })

    const wsUrl = typeof window !== "undefined" && window.location.hostname === "localhost" ? "ws://localhost:3200" : "wss://aivory.uk/yjs"
    let provider: WebsocketProvider | null = null
    try {
      provider = new WebsocketProvider(wsUrl, `workspace:db:${docId}`, doc, { connect: true, params: collabWsParams() })
      const agentType = typeof window !== "undefined" ? (localStorage.getItem("aivory:agentType") || "user") : "user"
      const userId = typeof window !== "undefined" ? (localStorage.getItem("aivory:userId") || "anon") : "anon"
      const color = agentType === "user" ? "#7c3aed" : agentType.includes("leads") ? "#f59e0b" : "#10b981"
      const name = agentType === "user" ? "You" : agentType.replace(/_/g, " ")
      provider.awareness.setLocalStateField("user", { name, color, agentType, userId })
    } catch {}

    return () => {
      alive = false
      if (putTimer) clearTimeout(putTimer)
      yRows.unobserveDeep(obs)
      provider?.destroy()
      doc.destroy()
    }
  }, [docId, storageKey])

  const guard = () => !readOnlyRef.current

  // The viewer as a person: owns and is recorded as creator of new tasks.
  const selfKey = selfId ? `user:${selfId}` : null
  const selfRef: PersonRef | null = selfId
    ? cleanPersonRef({ kind: "user", id: selfId, name: people.find((p) => p.id === selfId)?.name ?? "" })
    : null
  // Is the viewer following the open task (drawer Follow / Unfollow)?
  const following = selectedRow ? hasPerson(selectedRow.followers, selfKey) : false

  /** A new task row: created by + owned by the viewer, nobody assigned yet. */
  const blankRow = (over: Partial<Row> = {}): Row => {
    const base: Row = {
      id: uid(),
      title: "",
      status: defaultStatus(statuses),
      priority: "Med",
      assignee: "",
      assignees: [],
      owner: selfRef,
      createdBy: selfRef,
      createdAt: new Date().toISOString(),
      start: "",
      due: "",
      description: "",
      comments: [],
      cells: {},
      unlinked: "",
      followers: [],
      parentId: null,
      blockedBy: [],
      ...over,
    }
    // Creator, owner and assignees follow a new task.
    return { ...base, followers: addFollowers(base.followers, [base.createdBy, base.owner, ...base.assignees]) }
  }

  /**
   * Report a local edit to the server (activity + follower notices). The
   * server checks the claim against the stored row, so this waits for the
   * Yjs write (debounced PUT, ~2s) to land first.
   */
  const postEvent = (rowId: string, body: Record<string, unknown>) => {
    if (readOnlyRef.current) return
    setTimeout(() => {
      fetch(`/api/workspace/${docId}/database/${encodeURIComponent(rowId)}/events`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...collabAuthHeaders() },
        body: JSON.stringify(body),
      })
        .then(() => setActivityTick((t) => t + 1))
        .catch(() => {})
    }, 2500)
  }

  /** Tell newly assigned people/agents (inbox). The Yjs write is the source of truth. */
  const notifyAssigned = (rowId: string, added: PersonRef[]) => {
    if (added.length === 0) return
    fetch(`/api/workspace/${docId}/database/${encodeURIComponent(rowId)}/assigned`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...collabAuthHeaders() },
      body: JSON.stringify({ added }),
    }).catch(() => {})
  }

  const setAssignees = (row: Row, next: PersonRef[]) => {
    if (!guard()) return
    const added = addedAssignees(row.assignees, next)
    updateRow(row.id, { assignees: next, assignee: assigneeMirror(next), ...(added.length > 0 ? { followers: addFollowers(row.followers, added) } : {}) })
    notifyAssigned(row.id, addedAssignees(row.assignees, next))
  }

  const setOwner = (row: Row, next: PersonRef | null) => {
    if (!guard()) return
    updateRow(row.id, { owner: next, ...(next ? { followers: addFollowers(row.followers, [next]) } : {}) })
  }

  const toggleFollow = (row: Row) => {
    if (!guard() || !selfRef) return
    const following = hasPerson(row.followers, selfKey)
    updateRow(row.id, { followers: following ? removeFollower(row.followers, selfRef) : addFollowers(row.followers, [selfRef]) })
  }

  const addRow = () => {
    if (!guard()) return
    const yRows = yRowsRef.current
    const doc = docRef.current
    if (!yRows || !doc) return
    const r = blankRow()
    doc.transact(() => yRows.push([yMapFromRow(r)]), agentOrigin())
    postEvent(r.id, { kind: "created" })
  }

  const quickAddRow = () => {
    if (!guard() || !quickStatus) return
    const title = quickTitle.trim().slice(0, 100)
    if (!title) return
    const yRows = yRowsRef.current
    const doc = docRef.current
    if (!yRows || !doc) return
    const assignTo = (key: string | null): Partial<Row> => {
      const ref = key ? refFromKey(key, people) : null
      return ref ? { assignees: [ref], assignee: assigneeMirror([ref]) } : {}
    }
    const extra: Partial<Row> =
      groupBy === "status"
        ? {
            status: quickStatus,
            // Swimlane carry-over: new cards inherit the lane they were added in.
            ...(laneBy === "assignee" ? assignTo(quickLane) : {}),
            ...(laneBy === "priority" && quickLane !== null ? { priority: quickLane as Row["priority"] } : {}),
          }
        : groupBy === "assignee"
          ? { status: defaultStatus(statuses), ...assignTo(quickStatus) }
          : { status: defaultStatus(statuses), priority: quickStatus as Row["priority"] }
    const r = blankRow({ title, ...extra })
    doc.transact(() => yRows.push([yMapFromRow(r)]), agentOrigin())
    notifyAssigned(r.id, r.assignees)
    postEvent(r.id, { kind: "created" })
    setQuickTitle("")
    setQuickStatus(null)
    setQuickLane(null)
  }

  // Person groups (board columns / swimlanes): one per assignee in `list`,
  // people first then agents, plus "Unassigned". A task with several
  // assignees shows up in each of their groups (workload view).
  const personGroups = (list: Row[]): Array<{ key: string; label: string }> => {
    const seen = new Map<string, PersonRef>()
    for (const r of list) for (const p of r.assignees) if (!seen.has(personKey(p))) seen.set(personKey(p), p)
    const refs = [...seen.values()]
      .sort((a, b) => (a.kind === b.kind ? nameOf(a, people).localeCompare(nameOf(b, people)) : a.kind === "user" ? -1 : 1))
      .slice(0, 8)
    return [
      ...refs.map((p) => ({ key: personKey(p), label: p.kind === "agent" ? `${nameOf(p, people)} (agent)` : nameOf(p, people) })),
      { key: "", label: "Unassigned" },
    ]
  }

  const inPersonGroup = (r: Row, key: string): boolean =>
    key === "" ? r.assignees.length === 0 : r.assignees.some((p) => personKey(p) === key)

  // Swimlane partition for the status board (assignee lanes incl. Unassigned).
  const swimlanes = (): Array<{ key: string; label: string }> => {
    if (laneBy === "assignee") return personGroups(filtered)
    if (laneBy === "priority") return [...PRIORITIES].reverse().map((p) => ({ key: p, label: `${p} priority` }))
    return [{ key: "", label: "" }]
  }

  const inLane = (r: Row, key: string): boolean => {
    if (laneBy === "assignee") return inPersonGroup(r, key)
    if (laneBy === "priority") return r.priority === key
    return true
  }

  const inColumn = (r: Row, key: string): boolean => {
    if (groupBy === "assignee") return inPersonGroup(r, key)
    if (groupBy === "priority") return r.priority === key
    return r.status === key
  }

  const boardColumns = (): Array<{ key: string; label: string }> => {
    if (groupBy === "assignee") return personGroups(displayRows)
    if (groupBy === "priority") return [...PRIORITIES].reverse().map((p) => ({ key: p, label: `${p} priority` }))
    // Rows can carry a name the room no longer lists (renamed in another
    // tab, or written by an old client): give them a column instead of
    // hiding the cards.
    const extra = [...new Set(displayRows.map((r) => r.status))].filter((n) => n && !statusNames.includes(n))
    return [...statusNames, ...extra].map((s) => ({ key: s, label: s }))
  }

  /** Move a card between person columns: swap the source person for the target. */
  const reassignByDrop = (row: Row, fromKey: string, toKey: string) => {
    if (fromKey === toKey) return
    if (toKey === "") {
      setAssignees(row, [])
      return
    }
    const to = refFromKey(toKey, people)
    if (!to) return
    const kept = row.assignees.filter((p) => personKey(p) !== fromKey && personKey(p) !== toKey)
    setAssignees(row, [...kept, to].slice(-5))
  }

  /** Delete a task. A parent asks first: delete its sub-tasks too, or keep them. */
  const deleteRow = (id: string) => {
    if (!guard()) return
    const yRows = yRowsRef.current
    if (!yRows) return
    if (toRows(yRows).some((r) => r.parentId === id)) {
      setPendingDelete(id)
      return
    }
    removeRows(id, "keep")
  }

  /**
   * Remove a task (and with "delete" its sub-tasks) in one transaction.
   * Kept sub-tasks become top-level tasks; no task keeps waiting on a
   * deleted one.
   */
  const removeRows = (id: string, subtasks: "keep" | "delete") => {
    setPendingDelete(null)
    if (!guard()) return
    const yRows = yRowsRef.current
    const doc = docRef.current
    if (!yRows || !doc) return
    const all = toRows(yRows)
    if (!all.some((r) => r.id === id)) return
    const removed = new Set([id, ...(subtasks === "delete" ? descendantIds(all, id) : [])])
    doc.transact(() => {
      const maps = yRows.toArray()
      for (let i = maps.length - 1; i >= 0; i--) {
        const m = maps[i]
        if (removed.has(m.get("id") as string)) {
          yRows.delete(i, 1)
          continue
        }
        if (m.get("parentId") === id) m.set("parentId", null)
        const bb = cleanBlockedBy(m.get("blockedBy"))
        if (bb.some((b) => removed.has(b))) m.set("blockedBy", bb.filter((b) => !removed.has(b)))
      }
    }, agentOrigin())
    if (selectedId && removed.has(selectedId)) setSelectedId(null)
  }

  const updateRow = (id: string, patch: Partial<Row>) => {
    if (!guard()) return
    const yRows = yRowsRef.current
    const doc = docRef.current
    if (!yRows || !doc) return
    const idx = toRows(yRows).findIndex((x) => x.id === id)
    if (idx < 0) return
    const prev = toRows(yRows)[idx]
    const m = yRows.get(idx) as Y.Map<unknown>
    doc.transact(() => {
      for (const [k, v] of Object.entries(patch)) m.set(k, v)
    }, agentOrigin())
    // Moving a blocked task into an in-progress status is allowed; say what it still waits on.
    if (patch.status !== undefined && entersInProgress(statuses, prev.status, patch.status)) {
      const waiting = openBlockers(toRows(yRows), prev, statuses)
      if (waiting.length > 0) {
        const what = waiting.length === 1 ? `“${waiting[0].title || "Untitled"}”` : `${waiting.length} open tasks`
        setNotice(`“${prev.title || "Untitled"}” is still blocked by ${what} — moved to ${patch.status} anyway.`)
      }
    }
    // Same idea for a done-group status while a "required before Done" field is empty.
    if (patch.status !== undefined) {
      const missing = missingOnDone(statuses, fields, prev.status, patch.status, patch.cells ?? prev.cells)
      if (missing.length > 0) setNotice(`“${prev.title || "Untitled"}” moved to ${patch.status} without: ${missing.map((m) => m.name).join(", ")}.`)
    }
    // Tracked changes → activity + follower notices (server verifies them).
    if (patch.status !== undefined && patch.status !== prev.status) postEvent(id, { kind: "status", from: prev.status })
    if (patch.due !== undefined && (patch.due || "") !== (prev.due || "")) postEvent(id, { kind: "due", from: prev.due })
    if (patch.owner !== undefined && (patch.owner ? personKey(patch.owner) : "") !== (prev.owner ? personKey(prev.owner) : "")) {
      postEvent(id, { kind: "owner", from: prev.owner })
    }
  }

  /** Inline "Add sub-task" in the drawer: a new task under `parent` (same blankRow rules). */
  const addSubtask = (parent: Row) => {
    if (!guard()) return
    const title = (subDraft.parentId === parent.id ? subDraft.text : "").trim().slice(0, 200)
    if (!title) return
    const yRows = yRowsRef.current
    const doc = docRef.current
    if (!yRows || !doc) return
    const r = blankRow({ title, parentId: parent.id })
    doc.transact(() => yRows.push([yMapFromRow(r)]), agentOrigin())
    postEvent(r.id, { kind: "created" })
    setSubDraft({ parentId: parent.id, text: "" })
    setExpanded((prev) => new Set(prev).add(parent.id))
  }

  const setParent = (row: Row, parentId: string | null) => {
    if (parentProblem(rows, row.id, parentId)) return
    updateRow(row.id, { parentId })
  }

  const addBlocker = (row: Row, blockerId: string) => {
    const next = [...row.blockedBy, blockerId]
    const why = blockedByProblem(rows, row.id, next)
    if (why) {
      setNotice(why === "cycle" ? "That task already waits on this one — a loop isn't allowed." : "Can't add that blocker.")
      return
    }
    updateRow(row.id, { blockedBy: next })
  }

  const removeBlocker = (row: Row, blockerId: string) => {
    updateRow(row.id, { blockedBy: row.blockedBy.filter((b) => b !== blockerId) })
  }

  /** Rows `row` may wait on: not itself, not already listed, no loop. */
  const blockerCandidates = (row: Row): Row[] =>
    displayRows.filter((c) => c.id !== row.id && !row.blockedBy.includes(c.id) && !blockedByProblem(rows, row.id, [...row.blockedBy, c.id]))

  /** Rows `row` may become a sub-task of (top-level, not itself; `row` has no sub-tasks). */
  const parentCandidates = (row: Row): Row[] => displayRows.filter((c) => !parentProblem(rows, row.id, c.id))

  const onDropKanban = (e: React.DragEvent, key: string) => {
    const id = e.dataTransfer.getData("text/plain")
    if (!id) return
    // WIP pre-check (mirrors the server 409 gate): block the drop locally
    // with a notice instead of writing a move the server would reject.
    if (groupBy === "status") {
      const limit = wip[key]
      if (limit !== undefined) {
        const count = rows.filter((r) => r.status === key && r.id !== id).length
        if (count + 1 > limit) {
          setNotice(`WIP limit reached for ${key} (${limit}) — finish something first.`)
          return
        }
      }
    }
    if (groupBy === "assignee") {
      const row = displayRows.find((r) => r.id === id)
      if (row) reassignByDrop(row, e.dataTransfer.getData("application/x-aivory-from"), key)
      return
    }
    updateRow(id, groupBy === "priority" ? { priority: key as Row["priority"] } : { status: key })
  }

  // Days (ISO) a row occupies on the calendar: the full start→due span when
  // both are set, otherwise the single set date. Capped to avoid runaways.
  const spanDays = (r: Row): string[] => {
    if (r.start && r.due && r.start < r.due) {
      const out: string[] = []
      let cur = r.start
      while (cur <= r.due && out.length < 62) {
        out.push(cur)
        const d = new Date(cur + "T00:00:00")
        d.setDate(d.getDate() + 1)
        cur = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
      }
      return out
    }
    if (r.due) return [r.due]
    if (r.start) return [r.start]
    return []
  }

  // Calendar drag: drop a card on a day to (re)schedule it. Same Yjs path
  // as the date input — no server round-trip needed for the move itself.
  // Dropping before start pulls the whole span (keeps start <= due).
  const onDropDay = (e: React.DragEvent, iso: string) => {
    e.preventDefault()
    const id = e.dataTransfer.getData("text/plain")
    if (!id || !guard()) return
    const row = rows.find((r) => r.id === id)
    if (!row || row.due === iso) return
    if (row.start && iso < row.start) updateRow(id, { due: iso, start: iso })
    else updateRow(id, { due: iso })
  }

  const onDropUndated = (e: React.DragEvent) => {
    e.preventDefault()
    const id = e.dataTransfer.getData("text/plain")
    if (!id || !guard()) return
    const row = rows.find((r) => r.id === id)
    if (!row || !row.due) return
    updateRow(id, { due: "" })
  }

  const addComment = (text: string, mentions: PersonRef[]) => {
    if (!selectedRow || !text.trim() || readOnlyRef.current) return
    const author = selfRef ? nameOf(selfRef, people) : "You"
    const comment: RowComment = {
      id: newCommentId(),
      text: text.trim().slice(0, 500),
      author,
      at: new Date().toISOString(),
      ...(selfRef ? { authorRef: selfRef } : {}),
      ...(mentions.length > 0 ? { mentions } : {}),
    }
    // Commenting, and being @mentioned, makes you a follower.
    updateRow(selectedRow.id, {
      comments: [...selectedRow.comments, comment],
      followers: addFollowers(selectedRow.followers, [selfRef, ...mentions]),
    })
    if (selfRef) postEvent(selectedRow.id, { kind: "comment", commentId: comment.id })
  }

  /** CSV assignee cell → typed refs when every token resolves (email / name / agent), else legacy text. */
  const csvAssignee = (text: string): { assignees: PersonRef[] } | { assignee: string } => {
    const parts = text.includes(";") || text.includes("<") ? text.split(";") : text.split(/[;,]/)
    const tokens = parts.map((t) => t.trim()).filter(Boolean)
    const refs: PersonRef[] = []
    for (const t of tokens) {
      const ref = resolveCsvPerson(t, people)
      if (ref && !refs.some((r) => personKey(r) === personKey(ref))) refs.push(ref)
    }
    return refs.length > 0 && refs.length === tokens.length ? { assignees: refs.slice(0, 5) } : { assignee: text.slice(0, 100) }
  }

  const exportCsv = () => {
    const csv = exportRowsCsv(rows, fields, people)
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }))
    const a = document.createElement("a")
    a.href = url
    a.download = `tasks-${new Date().toISOString().slice(0, 10)}.csv`
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    setNotice(`Exported ${rows.length} task${rows.length === 1 ? "" : "s"}.`)
  }

  const importCsv = async (file: File) => {
    if (importing || readOnlyRef.current) return
    setImporting(true)
    setNotice(null)
    try {
      const text = await file.text()
      const parsed = parseCsv(text).slice(0, MAX_CSV_IMPORT_ROWS + 1)
      if (parsed.length === 0) {
        setNotice("CSV is empty.")
        return
      }
      const KNOWN = new Set<string>(CSV_BUILTIN_COLUMNS)
      const first = parsed[0].map((c) => c.trim().toLowerCase())
      const hasHeader = first.includes("title")
      const idx: Record<string, number> = {}
      if (hasHeader) {
        first.forEach((h, i) => {
          if (KNOWN.has(h) && idx[h] === undefined) idx[h] = i
        })
      } else {
        // NOTE: start appended LAST so legacy headerless CSVs keep their order.
        ;["title", "status", "priority", "assignee", "due", "description", "start"].forEach((h, i) => {
          idx[h] = i
        })
      }
      // Custom-field columns (header = field name, or "field:<name>").
      const fieldCols = hasHeader ? fieldColumns(parsed[0], fields) : {}
      const body = hasHeader ? parsed.slice(1) : parsed
      let ok = 0
      let skipped = 0
      let badCells = 0
      for (const cells of body.slice(0, MAX_CSV_IMPORT_ROWS)) {
        const at = (k: string) => (idx[k] !== undefined ? csvUnguard((cells[idx[k]] ?? "").trim()) : "")
        const title = at("title")
        if (!title && !at("description")) {
          skipped++
          continue
        }
        const custom = csvRowCells(cells, fieldCols, fields, people)
        badCells += custom.problems.length
        try {
          const r = await fetch(`/api/workspace/${docId}/database`, {
            method: "POST",
            headers: { "Content-Type": "application/json", ...collabAuthHeaders() },
            body: JSON.stringify({
              title: title.slice(0, 200) || "Untitled",
              status: toRoomStatus(at("status")),
              priority: ["Low", "Med", "High"].includes(at("priority")) ? at("priority") : "Med",
              ...csvAssignee(at("assignee")),
              start: at("start").slice(0, 20),
              due: at("due").slice(0, 20),
              description: at("description").slice(0, 4000),
              ...(Object.keys(custom.cells).length > 0 ? { cells: custom.cells } : {}),
            }),
          })
          if (r.ok) ok++
          else skipped++
        } catch {
          skipped++
        }
      }
      setNotice(`Imported ${ok} task${ok === 1 ? "" : "s"}${skipped ? ` · ${skipped} skipped` : ""}${badCells ? ` · ${badCells} field value${badCells === 1 ? "" : "s"} skipped (no match)` : ""}.`)
    } catch {
      setNotice("Could not read that CSV file.")
    }
    setImporting(false)
  }

  const baseFiltered = displayRows.filter((r) => {
    const statusOk = statusFilter === "All" || r.status === statusFilter
    const prioOk = priorityFilter === "All" || r.priority === priorityFilter
    const needle = q.trim().toLowerCase()
    const searchOk = !needle || r.title.toLowerCase().includes(needle) || r.assignee.toLowerCase().includes(needle) || r.id.toLowerCase().includes(needle) || cellsMatchSearch(r.cells, fields, needle)
    const dueOk = dueFilter === "All" || matchesDueFilter(r.due, r.status, dueFilter, new Date().toISOString().slice(0, 10), statuses)
    const peopleOk = matchesPeopleFilter(r, peopleFilter, selfKey)
    const fieldsOk = personFields.every((f) => matchesPersonCellFilter(cellPeople(r.cells[f.id]), activeFieldFilters[f.id] ?? "All", selfKey))
    return statusOk && prioOk && searchOk && dueOk && peopleOk && fieldsOk
  })

  const priorityRank: Record<string, number> = { High: 3, Med: 2, Low: 1 }
  // Sort by the room's status order (grouped: to do → in progress → done → canceled).
  const statusRank: Record<string, number> = Object.fromEntries(statusNames.map((n, i) => [n, i]))
  // A custom-field sort whose field was deleted falls back to the title.
  const sortFieldId = fieldSortId(sortField)
  const sortDef = sortFieldId ? fields.find((f) => f.id === sortFieldId && isSortableField(f)) ?? null : null
  const filtered = [...baseFiltered].sort((a, b) => {
    const dir = sortDir === "asc" ? 1 : -1
    if (sortField === "priority") return (priorityRank[a.priority] - priorityRank[b.priority]) * dir
    if (sortField === "status") return ((statusRank[a.status] ?? 99) - (statusRank[b.status] ?? 99)) * dir
    if (sortField === "start") return ((a.start || "") < (b.start || "") ? -1 : (a.start || "") > (b.start || "") ? 1 : 0) * dir
    if (sortField === "due") return ((a.due || "") < (b.due || "") ? -1 : (a.due || "") > (b.due || "") ? 1 : 0) * dir
    if (sortField === "assignee") return a.assignee.localeCompare(b.assignee) * dir
    if (sortDef) return compareFieldCells(sortDef, a.cells[sortDef.id], b.cells[sortDef.id], sortDir) || a.title.localeCompare(b.title)
    // title default
    return a.title.localeCompare(b.title) * dir
  })

  // Structure lookups (sub-tasks, blockers) over every row, not just the filtered ones.
  const rowById = new Map(displayRows.map((r) => [r.id, r]))
  /** The row's parent when it exists (a deleted parent leaves a top-level task). */
  const parentOf = (r: Row): Row | null => (r.parentId && r.parentId !== r.id ? rowById.get(r.parentId) ?? null : null)
  const childrenOf = (id: string): Row[] => displayRows.filter((r) => r.parentId === id && r.id !== id)

  // Table order: each parent, then (when expanded) its sub-tasks indented
  // under it. A sub-task whose parent is filtered out shows on its own,
  // marked as a sub-task.
  const tableRows: Array<{ row: Row; nested: boolean }> = []
  {
    const shown = new Set(filtered.map((r) => r.id))
    for (const r of filtered) {
      const parent = parentOf(r)
      if (parent && shown.has(parent.id)) continue
      tableRows.push({ row: r, nested: false })
      if (expanded.has(r.id)) for (const c of filtered) if (c.parentId === r.id && c.id !== r.id) tableRows.push({ row: c, nested: true })
    }
  }
  // Drawer structure (the open task's parent, sub-tasks, and who waits on it).
  const drawerParent = selectedRow ? parentOf(selectedRow) : null
  const drawerKids = selectedRow ? childrenOf(selectedRow.id) : []
  const statusCounts: Record<string, number> = {}
  for (const r of rows) statusCounts[r.status] = (statusCounts[r.status] ?? 0) + 1
  const drawerProgress = selectedRow ? subtaskProgress(displayRows, selectedRow.id, statuses) : { done: 0, total: 0 }
  const drawerBlocking = selectedRow ? blocking(displayRows, selectedRow.id) : []
  const subDraftText = selectedRow && subDraft.parentId === selectedRow.id ? subDraft.text : ""
  const pendingTarget = pendingDelete ? rowById.get(pendingDelete) ?? null : null
  const pendingKids = pendingDelete ? childrenOf(pendingDelete).length : 0
  const toggleExpanded = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  // Calendar helpers (current month)
  const now = new Date()
  const year = now.getFullYear()
  const month = now.getMonth()
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const firstDow = new Date(year, month, 1).getDay()
  const monthName = now.toLocaleString("en-US", { month: "long", year: "numeric" })
  const days = Array.from({ length: daysInMonth }, (_, i) => i + 1)

  return (
    <div className="mx-auto w-full max-w-[900px]">
      {/* Saved views tabs — AppFlowy-style: “All” + user saved views (persisted in pg props.dbViews) */}
      {viewsLoaded && (
        <div className="mb-3 flex items-center gap-1.5 overflow-x-auto pb-1">
          <button
            onClick={() => { setActiveViewId(null); setView("table"); setStatusFilter("All"); clearSecondaryFilters(); setQ(""); setSortField("title"); setSortDir("asc") }}
            className={`shrink-0 rounded-full border px-3 py-1 text-[12px] ${activeViewId === null ? "border-white/[0.16] bg-white/[0.12] font-medium text-white" : "border-line bg-white/[0.04] text-white/50 hover:text-white/80"}`}
          >
            All
          </button>
          {savedViews.map((v) => (
            <span key={v.id} className={`group inline-flex shrink-0 items-center gap-1 rounded-full border px-3 py-1 text-[12px] ${activeViewId === v.id ? "border-white/[0.16] bg-white/[0.12] font-medium text-white" : "border-line bg-white/[0.04] text-white/50 hover:text-white/80"}`}>
              <button onClick={() => applyView(v)} className="max-w-[120px] truncate text-left">
                {v.name}
              </button>
              {!readOnly && (
                <button onClick={() => deleteView(v.id)} title="Delete view" className="rounded-full p-0.5 opacity-40 hover:bg-black/10 group-hover:opacity-80">
                  <Trash2 className="h-3 w-3" />
                </button>
              )}
            </span>
          ))}
          {!readOnly && (
            <button
              onClick={saveCurrentAsView}
              disabled={savingView || savedViews.length >= 10}
              title={savedViews.length >= 10 ? "Max 10 views" : "Save current filters as a view"}
              className="inline-flex shrink-0 items-center gap-1 rounded-full border border-dashed border-white/15 bg-transparent px-3 py-1 text-[12px] text-white/40 hover:text-white/70 disabled:opacity-30"
            >
              <BookmarkPlus className="h-3 w-3" /> Save view
            </button>
          )}
        </div>
      )}

      {/* Insights — lightweight SVG charts (no extra deps): donut by status + bars by priority */}
      {notice && (
        <div className="mb-3 rounded-xl bg-white/[0.05] px-4 py-2.5 text-[13px] text-white/75">
          {notice}
        </div>
      )}
      {rows.length > 0 && (
        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-2xl border border-line bg-white/[0.025] p-4">
            <div className="mb-3 text-[11px] font-medium uppercase tracking-wider text-white/30">By status</div>
            <DonutByStatus rows={rows} statuses={statuses} />
          </div>
          <div className="rounded-2xl border border-line bg-white/[0.025] p-4">
            <div className="mb-3 text-[11px] font-medium uppercase tracking-wider text-white/30">By priority</div>
            <BarsByPriority rows={rows} />
            <div className="mt-3 text-[11px] text-white/25">{rows.filter((r) => !r.due).length} without due date · {rows.filter((r) => r.due && new Date(r.due) < new Date(new Date().toISOString().slice(0,10))).length} overdue</div>
          </div>
        </div>
      )}

      {/* Header — database title + view switcher */}
      <div className="mb-4 flex flex-col gap-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 rounded-full bg-white/[0.04] p-1">
              <button
                onClick={() => { setView("table"); setActiveViewId(null) }}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-medium transition ${view === "table" ? "bg-white/[0.12] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]" : "text-white/50 hover:text-white/80"}`}
              >
                <Table className="h-3.5 w-3.5" />
                Table
              </button>
              <button
                onClick={() => { setView("kanban"); setActiveViewId(null) }}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-medium transition ${view === "kanban" ? "bg-white/[0.12] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]" : "text-white/50 hover:text-white/80"}`}
              >
                <Kanban className="h-3.5 w-3.5" />
                Board
              </button>
              <button
                onClick={() => { setView("calendar"); setActiveViewId(null) }}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-medium transition ${view === "calendar" ? "bg-white/[0.12] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]" : "text-white/50 hover:text-white/80"}`}
              >
                <Calendar className="h-3.5 w-3.5" />
                Calendar
              </button>
            </div>
            <span className="text-[12px] text-white/25">{filtered.length}/{rows.length}</span>
            {!ready && <span className="text-[11px] text-white/25">Loading…</span>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 rounded-full border border-line bg-white/[0.04] px-3 py-1.5">
              <Search className="h-3.5 w-3.5 text-white/30" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" className="w-[110px] bg-transparent text-[12px] text-white/70 placeholder:text-white/25 outline-none" />
            </label>
            <div className="flex items-center gap-1 rounded-full bg-white/[0.04] p-1">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="bg-transparent px-2 py-1 text-[12px] text-white/60 outline-none"
              >
                <option value="All">All status</option>
                {statusNames.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <span className="text-white/10">|</span>
              <select value={sortField} onChange={(e) => setSortField(e.target.value)} className="bg-transparent px-2 py-1 text-[12px] text-white/60 outline-none">
                <option value="title">Title</option>
                <option value="status">Status</option>
                <option value="priority">Priority</option>
                <option value="start">Start</option>
                <option value="due">Due</option>
                <option value="assignee">Assignee</option>
                {fields.filter(isSortableField).map((f) => (
                  <option key={f.id} value={fieldSortValue(f.id)}>
                    {f.name}
                  </option>
                ))}
              </select>
              <button onClick={() => setSortDir(sortDir === "asc" ? "desc" : "asc")} title={sortDir === "asc" ? "Ascending" : "Descending"} className="rounded-full bg-white/[0.06] p-1 text-white/50 hover:text-white/80">
                <ArrowUpNarrowWide className={`h-3.5 w-3.5 transition ${sortDir === "desc" ? "rotate-180" : ""}`} />
              </button>
            </div>
            <TaskFilters
              priority={priorityFilter}
              due={dueFilter}
              people={peopleFilter}
              fieldFilters={activeFieldFilters}
              personFields={personFields}
              members={people}
              agents={agents}
              selfId={selfId}
              onPriority={setPriorityFilter}
              onDue={setDueFilter}
              onPeople={setPeopleFilter}
              onFieldFilter={(id, v) => setFieldFilters((prev) => ({ ...prev, [id]: v }))}
              onClear={clearSecondaryFilters}
            />
            {!readOnly && templates.length > 0 && (
              <select
                onChange={(e) => {
                  const tpl = templates.find((t) => t.id === e.target.value)
                  if (tpl) applyTemplate(tpl)
                  e.target.selectedIndex = 0
                }}
                defaultValue=""
                className="rounded-full border border-line bg-white/[0.04] px-3 py-2 text-[12px] text-white/60 outline-none"
                title="Use template"
              >
                <option value="">Template…</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            )}
            {!readOnly && (
              <button
                onClick={() => setShowGallery(true)}
                title="Browse task templates"
                className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white/[0.04] px-4 py-2 text-[12.5px] font-medium text-white/70 hover:bg-white/[0.08] hover:text-white"
              >
                <LayoutTemplate className="h-3.5 w-3.5" />
                Gallery
              </button>
            )}
            {!readOnly && (
              <>
                <button
                  onClick={() => setShowStatuses((v) => !v)}
                  title="Manage statuses: names, groups and order"
                  className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-[12.5px] font-medium ${showStatuses ? "border-white/[0.16] bg-white/[0.12] text-white" : "border-line bg-white/[0.04] text-white/70 hover:bg-white/[0.08] hover:text-white"}`}
                >
                  Statuses · {statuses.length}
                </button>
                <button
                  onClick={() => setShowFields((v) => !v)}
                  title="Manage custom fields"
                  className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-[12.5px] font-medium ${showFields ? "border-white/[0.16] bg-white/[0.12] text-white" : "border-line bg-white/[0.04] text-white/70 hover:bg-white/[0.08] hover:text-white"}`}
                >
                  Fields{fields.length ? ` · ${fields.length}` : ""}
                </button>
                <button
                  onClick={() => setShowAutomations((v) => !v)}
                  title="Automate: when a card enters a status, assign, comment, or move it"
                  className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-[12.5px] font-medium ${showAutomations ? "border-white/[0.16] bg-white/[0.12] text-white" : "border-line bg-white/[0.04] text-white/70 hover:bg-white/[0.08] hover:text-white"}`}
                >
                  <Zap className="h-3.5 w-3.5" />
                  Automate{automations.length ? ` · ${automations.length}` : ""}
                </button>
                <input
                  ref={importRef}
                  type="file"
                  accept=".csv,text/csv"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) void importCsv(f)
                    e.target.value = ""
                  }}
                />
                <button
                  onClick={() => importRef.current?.click()}
                  disabled={importing}
                  title="Import tasks from CSV (title,status,priority,assignee,start,due,description + one column per custom field; people by email or name)"
                  className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white/[0.04] px-4 py-2 text-[12.5px] font-medium text-white/70 hover:bg-white/[0.08] hover:text-white disabled:opacity-40"
                >
                  <Upload className="h-3.5 w-3.5" />
                  {importing ? "Importing…" : "Import"}
                </button>
                <button
                  onClick={exportCsv}
                  disabled={rows.length === 0}
                  title="Export all tasks, with custom fields, to CSV"
                  className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white/[0.04] px-4 py-2 text-[12.5px] font-medium text-white/70 hover:bg-white/[0.08] hover:text-white disabled:opacity-40"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export
                </button>
                <button
                  onClick={addRow}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.14] bg-white/[0.12] px-4 py-2 text-[12.5px] font-medium text-white transition hover:bg-white/[0.18]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  New
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {showStatuses && !readOnly && (
        <div className="mb-4 rounded-2xl border border-line bg-white/[0.025] p-4">
          <div className="mb-2 text-[11px] font-medium uppercase tracking-wider text-white/30">
            Statuses · {statuses.length}/{MAX_STATUSES}
          </div>
          <TaskStatuses
            statuses={statuses}
            counts={statusCounts}
            onRename={renameStatus}
            onRegroup={regroupStatus}
            onNudge={nudgeStatus}
            onAdd={addStatus}
            onDelete={deleteStatus}
          />
        </div>
      )}

      {showFields && !readOnly && (
        <div className="mb-4 rounded-2xl border border-line bg-white/[0.025] p-4">
          <div className="mb-2 text-[11px] font-medium uppercase tracking-wider text-white/30">
            Custom fields · {fields.length}/20
          </div>
          {fields.length > 0 && (
            <div className="mb-3 flex flex-col gap-1.5">
              {fields.map((f) => (
                <div key={f.id} className="group flex items-center justify-between gap-2 rounded-xl border border-line bg-white/[0.02] px-3 py-2">
                  <span className="min-w-0 truncate text-[12px] text-white/70">
                    {f.name}{" "}
                    <span className="text-white/25">
                      · {f.type}
                      {f.type === "relation" && f.targetDocId ? ` → ${f.targetDocId}` : ""}
                      {f.type === "rollup" && f.relationFieldId ? ` · ${f.rollupOp}` : ""}
                      {f.type === "person" && f.single ? " · single person" : ""}
                      {f.requiredForDone ? " · required for Done" : ""}
                      {f.options.length ? ` · ${f.options.join(", ")}` : ""}
                    </span>
                  </span>
                  {f.type === "person" && (
                    <button
                      onClick={() => toggleFieldSingle(f.id)}
                      title={f.single ? "Allow several people in this field" : "Allow only one person in this field"}
                      className="ml-auto shrink-0 rounded-full border border-line px-2 py-0.5 text-[11px] text-white/45 opacity-0 hover:text-white/80 group-hover:opacity-100"
                    >
                      {f.single ? "Allow several" : "Single person"}
                    </button>
                  )}
                  {f.type !== "rollup" && (
                    <button
                      onClick={() => toggleFieldRequired(f.id)}
                      title={f.requiredForDone ? "Stop warning when a task is moved to Done without this" : "Warn when a task is moved to Done while this is empty"}
                      className={`${f.type === "person" ? "" : "ml-auto "}shrink-0 rounded-full border border-line px-2 py-0.5 text-[11px] text-white/45 hover:text-white/80 ${f.requiredForDone ? "" : "opacity-0 group-hover:opacity-100"}`}
                    >
                      {f.requiredForDone ? "Not required" : "Require for Done"}
                    </button>
                  )}
                  <button onClick={() => removeField(f.id)} title="Delete field (its values are removed from every task)" className="shrink-0 rounded px-1.5 py-0.5 text-[12px] text-white/20 opacity-0 hover:text-red-300 group-hover:opacity-100">
                    ✕
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={newFieldName}
              onChange={(e) => setNewFieldName(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") addField() }}
              placeholder="Field name"
              className="w-[160px] rounded-full border border-line bg-white/[0.04] px-3 py-1.5 text-[12px] text-white/80 placeholder:text-white/30 outline-none"
            />
            <select value={newFieldType} onChange={(e) => setNewFieldType(e.target.value as FieldDef["type"])} className="rounded-full border border-line bg-white/[0.04] px-3 py-1.5 text-[12px] text-white/70 outline-none">
              <option value="text">Text</option>
              <option value="number">Number</option>
              <option value="select">Select</option>
              <option value="multi">Multi-select</option>
              <option value="checkbox">Checkbox</option>
              <option value="date">Date</option>
              <option value="url">URL</option>
              <option value="relation">Relation</option>
              <option value="rollup">Rollup</option>
              <option value="person">Person</option>
            </select>
            {(newFieldType === "select" || newFieldType === "multi") && (
              <input
                value={newFieldOptions}
                onChange={(e) => setNewFieldOptions(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") addField() }}
                placeholder="Options, comma separated"
                className="w-[220px] rounded-full border border-line bg-white/[0.04] px-3 py-1.5 text-[12px] text-white/80 placeholder:text-white/30 outline-none"
              />
            )}
            {newFieldType === "person" && (
              <label className="flex items-center gap-1.5 text-[12px] text-white/50">
                <input type="checkbox" checked={newFieldSingle} onChange={(e) => setNewFieldSingle(e.target.checked)} />
                Single person
              </label>
            )}
            {newFieldType === "relation" && (
              <input
                value={newFieldTarget}
                onChange={(e) => setNewFieldTarget(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") addField() }}
                placeholder="Target doc id"
                className="w-[180px] rounded-full border border-line bg-white/[0.04] px-3 py-1.5 text-[12px] text-white/80 placeholder:text-white/30 outline-none"
              />
            )}
            {newFieldType === "rollup" && (
              <>
                <select
                  value={newFieldRelation}
                  onChange={(e) => setNewFieldRelation(e.target.value)}
                  className="rounded-full border border-line bg-white/[0.04] px-3 py-1.5 text-[12px] text-white/70 outline-none"
                  title="Relation to aggregate"
                >
                  <option value="">Relation…</option>
                  {fields
                    .filter((f) => f.type === "relation")
                    .map((f) => (
                      <option key={f.id} value={f.id}>{f.name}</option>
                    ))}
                </select>
                <select
                  value={newFieldOp}
                  onChange={(e) => setNewFieldOp(e.target.value as "count" | "donePct" | "sum")}
                  className="rounded-full border border-line bg-white/[0.04] px-3 py-1.5 text-[12px] text-white/70 outline-none"
                  title="Aggregation"
                >
                  <option value="count">Count</option>
                  <option value="donePct">% Done</option>
                  <option value="sum">Sum</option>
                </select>
                {newFieldOp === "sum" && (
                  <input
                    value={newFieldNumber}
                    onChange={(e) => setNewFieldNumber(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") addField() }}
                    placeholder="Number field id in target"
                    className="w-[180px] rounded-full border border-line bg-white/[0.04] px-3 py-1.5 text-[12px] text-white/80 placeholder:text-white/30 outline-none"
                  />
                )}
              </>
            )}
            <button onClick={addField} disabled={!newFieldName.trim() || fields.length >= 20} className="rounded-full border border-white/[0.14] bg-white/[0.12] px-4 py-1.5 text-[12px] font-medium text-white hover:bg-white/[0.18] disabled:opacity-40">
              Add field
            </button>
          </div>
        </div>
      )}

      {showAutomations && !readOnly && (
        <div className="mb-4 rounded-2xl border border-line bg-white/[0.025] p-4">
          <div className="mb-2 text-[11px] font-medium uppercase tracking-wider text-white/30">
            Automations · {automations.length}/20
          </div>
          <div className="mb-3 text-[12px] leading-relaxed text-white/35">
            When a card enters a status, assign it, set a person field, comment, or move it on. Chained moves never re-trigger.
          </div>
          {automations.length > 0 && (
            <div className="mb-3 flex flex-col gap-1.5">
              {automations.map((r) => (
                <div key={r.id} className="group flex items-center justify-between gap-2 rounded-xl border border-line bg-white/[0.02] px-3 py-2">
                  <span className="min-w-0 truncate text-[12px] text-white/70">
                    {r.name}{" "}
                    <span className="text-white/25">
                      · on {r.whenStatus}
                      {r.setAssignee ? ` → ${ruleAssigneeLabel(r.setAssignee)}` : ""}
                      {r.setField ? ` · ${ruleFieldLabel(r.setField)}` : ""}
                      {r.addComment ? " + comment" : ""}
                      {r.moveTo ? ` → ${r.moveTo}` : ""}
                    </span>
                  </span>
                  <button onClick={() => removeAutomation(r.id)} title="Delete automation" className="shrink-0 rounded px-1.5 py-0.5 text-[12px] text-white/20 opacity-0 hover:text-red-300 group-hover:opacity-100">
                    ✕
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={newRuleName}
              onChange={(e) => setNewRuleName(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") addAutomation() }}
              placeholder="Rule name"
              className="w-[160px] rounded-full border border-line bg-white/[0.04] px-3 py-1.5 text-[12px] text-white/80 placeholder:text-white/30 outline-none"
            />
            <span className="text-[12px] text-white/30">when entering</span>
            <select value={ruleWhen} onChange={(e) => setNewRuleWhen(e.target.value)} className="rounded-full border border-line bg-white/[0.04] px-3 py-1.5 text-[12px] text-white/70 outline-none">
              {statusNames.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            <select
              value={newRuleAssignee}
              onChange={(e) => setNewRuleAssignee(e.target.value)}
              title="Assign to (optional)"
              className="max-w-[170px] rounded-full border border-line bg-white/[0.04] px-3 py-1.5 text-[12px] text-white/70 outline-none"
            >
              <option value="">No assign</option>
              {people.length > 0 && (
                <optgroup label="People">
                  {people.map((p) => (
                    <option key={p.id} value={`user:${p.id}`}>Assign {p.name}</option>
                  ))}
                </optgroup>
              )}
              {agents.length > 0 && (
                <optgroup label="Agents">
                  {agents.map((a) => (
                    <option key={a.type} value={a.type}>Assign {a.name}</option>
                  ))}
                </optgroup>
              )}
            </select>
            <input
              value={newRuleComment}
              onChange={(e) => setNewRuleComment(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") addAutomation() }}
              placeholder="Comment (optional)"
              className="w-[200px] rounded-full border border-line bg-white/[0.04] px-3 py-1.5 text-[12px] text-white/80 placeholder:text-white/30 outline-none"
            />
            <select
              value={newRuleMoveTo}
              onChange={(e) => setNewRuleMoveTo(e.target.value)}
              title="Move to (optional)"
              className="rounded-full border border-line bg-white/[0.04] px-3 py-1.5 text-[12px] text-white/70 outline-none"
            >
              <option value="">No move</option>
              {statusNames.filter((s) => s !== ruleWhen).map((s) => (
                <option key={s} value={s}>Move to {s}</option>
              ))}
            </select>
            {personFields.length > 0 && (
              <>
                <select
                  value={newRuleField}
                  onChange={(e) => setNewRuleField(e.target.value)}
                  title="Set a person field (optional)"
                  className="max-w-[150px] rounded-full border border-line bg-white/[0.04] px-3 py-1.5 text-[12px] text-white/70 outline-none"
                >
                  <option value="">No field</option>
                  {personFields.map((f) => (
                    <option key={f.id} value={f.id}>Set {f.name}</option>
                  ))}
                </select>
                {newRuleField && (
                  <select
                    value={newRuleFieldTo}
                    onChange={(e) => setNewRuleFieldTo(e.target.value)}
                    title="Who to set"
                    className="max-w-[150px] rounded-full border border-line bg-white/[0.04] px-3 py-1.5 text-[12px] text-white/70 outline-none"
                  >
                    <option value="owner">to the owner</option>
                    <option value="creator">to the creator</option>
                    {people.length > 0 && (
                      <optgroup label="People">
                        {people.map((p) => (
                          <option key={p.id} value={`user:${p.id}`}>{p.name}</option>
                        ))}
                      </optgroup>
                    )}
                    {agents.length > 0 && (
                      <optgroup label="Agents">
                        {agents.map((a) => (
                          <option key={a.type} value={`agent:${a.type}`}>{a.name}</option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                )}
              </>
            )}
            <button onClick={addAutomation} disabled={!newRuleName.trim() || automations.length >= 20} className="rounded-full border border-white/[0.14] bg-white/[0.12] px-4 py-1.5 text-[12px] font-medium text-white hover:bg-white/[0.18] disabled:opacity-40">
              Add rule
            </button>
          </div>
        </div>
      )}

      {ready && rows.length === 0 ? (
        <div className="rounded-[14px] border border-dashed border-white/10 py-14 text-center">
          <div className="text-[13px] text-white/40">{readOnly ? "No rows yet." : "No rows yet — add the first one."}</div>
          {!readOnly && (
            <button
              onClick={addRow}
              className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[#48484f] px-5 py-2 text-[12.5px] font-medium text-white hover:bg-[#55555d]"
            >
              <Plus className="h-3.5 w-3.5" />
              Add row
            </button>
          )}
        </div>
      ) : view === "table" ? (
        <div className="overflow-hidden rounded-[14px] border border-line bg-surface-1">
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-line bg-white/[0.02]">
                  {/* Title keeps a readable width; narrow containers (a room with its
                      side panel open) scroll the table sideways instead of
                      squeezing titles down to one letter. */}
                  <th className="min-w-[240px] px-4 py-2.5 text-[11px] font-medium uppercase tracking-widest text-white/30">Title</th>
                  <th className="px-3 py-2.5 text-[11px] font-medium uppercase tracking-widest text-white/30">Status</th>
                  <th className="px-3 py-2.5 text-[11px] font-medium uppercase tracking-widest text-white/30">Priority</th>
                  <th className="px-3 py-2.5 text-[11px] font-medium uppercase tracking-widest text-white/30">Assignees</th>
                  <th className="px-3 py-2.5 text-[11px] font-medium uppercase tracking-widest text-white/30">Owner</th>
                  <th className="px-3 py-2.5 text-[11px] font-medium uppercase tracking-widest text-white/30">Start</th>
                  <th className="px-3 py-2.5 text-[11px] font-medium uppercase tracking-widest text-white/30">Due</th>
                  {fields.map((f) => (
                    <th key={f.id} className="max-w-[180px] truncate px-3 py-2.5 text-[11px] font-medium uppercase tracking-widest text-white/30" title={`${f.name} · ${f.type}`}>{f.name}</th>
                  ))}
                  <th className="px-2 py-2.5 text-[11px] font-medium uppercase tracking-widest text-white/30"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {tableRows.map(({ row: r, nested }) => {
                  const kids = nested ? 0 : childrenOf(r.id).length
                  const progress = kids > 0 ? subtaskProgress(displayRows, r.id, statuses) : null
                  const parent = parentOf(r)
                  const waiting = openBlockers(displayRows, r, statuses)
                  return (
                  <tr key={r.id} className={`group hover:bg-white/[0.03] ${nested ? "bg-white/[0.012]" : ""}`}>
                    <td className="min-w-[240px] px-4 py-3">
                      <div className={`flex items-center gap-2 ${nested ? "pl-5" : ""}`}>
                        {kids > 0 ? (
                          <button
                            type="button"
                            onClick={() => toggleExpanded(r.id)}
                            aria-expanded={expanded.has(r.id)}
                            title={expanded.has(r.id) ? "Hide sub-tasks" : "Show sub-tasks"}
                            className="shrink-0 rounded p-0.5 text-white/40 hover:bg-white/[0.06] hover:text-white/75"
                          >
                            <ChevronRight className={`h-3.5 w-3.5 transition-transform ${expanded.has(r.id) ? "rotate-90" : ""}`} />
                          </button>
                        ) : parent ? (
                          <span title={`Sub-task of “${parent.title || "Untitled"}”`} className="shrink-0">
                            <CornerDownRight className="h-3.5 w-3.5 text-white/25" />
                          </span>
                        ) : (
                          <GripVertical className="h-3.5 w-3.5 shrink-0 text-white/15 opacity-0 group-hover:opacity-100" />
                        )}
                        <input
                          value={r.title}
                          disabled={readOnly}
                          onChange={(e) => updateRow(r.id, { title: e.target.value })}
                          placeholder="Untitled"
                          className="w-full bg-transparent text-[13.5px] text-white/85 placeholder:text-white/25 outline-none disabled:opacity-80"
                        />
                        {progress && (
                          <button
                            type="button"
                            onClick={() => toggleExpanded(r.id)}
                            title={`${progress.done} of ${progress.total} sub-tasks done`}
                            className={`inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[11px] ${progress.done === progress.total ? "bg-emerald-500/10 text-emerald-300" : "bg-white/[0.06] text-white/50"}`}
                          >
                            <ListChecks className="h-3 w-3" />
                            {progress.done}/{progress.total}
                          </button>
                        )}
                        {waiting.length > 0 && !isClosedStatus(statuses, r.status) && (
                          <span
                            title={`Waiting on ${waiting.map((b) => `“${b.title || "Untitled"}”`).join(", ")}`}
                            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-red-500/10 px-1.5 py-0.5 text-[11px] text-red-300"
                          >
                            <Ban className="h-3 w-3" />
                            Blocked
                          </span>
                        )}
                        {!readOnly && (
                          <button
                            onClick={() => deleteRow(r.id)}
                            title="Delete row"
                            className="shrink-0 rounded px-1.5 py-0.5 text-white/20 opacity-0 hover:bg-white/[0.06] hover:text-white/60 group-hover:opacity-100"
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <select
                        value={r.status}
                        disabled={readOnly}
                        onChange={(e) => updateRow(r.id, { status: e.target.value })}
                        className="rounded-full border bg-surface-2 px-2.5 py-1 text-[12px] text-white/70 outline-none disabled:opacity-60"
                      >
                        {statusOptions(r.status).map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-3 py-3">
                      <PriorityPill p={r.priority} />
                    </td>
                    <td className="px-3 py-3">
                      <PeoplePicker
                        value={r.assignees}
                        onChange={(next) => setAssignees(r, next)}
                        people={people}
                        agents={agents}
                        unlinked={r.unlinked}
                        readOnly={readOnly}
                        title={readOnly ? namesOf(r.assignees, people) || undefined : "Assign people or agents"}
                        className={`flex min-h-[26px] min-w-[72px] items-center gap-1.5 rounded-full px-1 text-left text-[13px] ${readOnly ? "" : "hover:bg-white/[0.05]"}`}
                      >
                        {r.assignees.length > 0 ? (
                          <>
                            <AvatarStack list={r.assignees} people={people} />
                            {r.assignees.length === 1 && <span className="max-w-[110px] truncate text-white/60">{nameOf(r.assignees[0], people)}</span>}
                          </>
                        ) : r.unlinked ? (
                          <span className="max-w-[120px] truncate text-white/40 italic" title="Not linked to a room member — click to pick someone">{r.unlinked}</span>
                        ) : (
                          <span className="flex items-center gap-1 text-white/25"><User className="h-3 w-3" />—</span>
                        )}
                      </PeoplePicker>
                    </td>
                    <td className="px-3 py-3">
                      <PeoplePicker
                        single
                        value={r.owner ? [r.owner] : []}
                        onChange={(next) => setOwner(r, next[0] ?? null)}
                        people={people}
                        agents={[]}
                        readOnly={readOnly}
                        title={readOnly ? undefined : "Who is accountable for this task"}
                        className={`flex min-h-[26px] items-center gap-1.5 rounded-full px-1 text-left text-[13px] ${readOnly ? "" : "hover:bg-white/[0.05]"}`}
                      >
                        {r.owner ? (
                          <>
                            <PersonAvatar person={r.owner} people={people} />
                            <span className="max-w-[100px] truncate text-white/60">{nameOf(r.owner, people)}</span>
                          </>
                        ) : (
                          <span className="text-white/25">—</span>
                        )}
                      </PeoplePicker>
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-1.5">
                        <Calendar className="h-3 w-3 text-white/25" />
                        <input
                          type="date"
                          value={r.start}
                          disabled={readOnly}
                          onChange={(e) => {
                            const v = e.target.value
                            if (v && r.due && v > r.due) updateRow(r.id, { start: v, due: v })
                            else updateRow(r.id, { start: v })
                          }}
                          className="bg-transparent text-[13px] text-white/60 outline-none disabled:opacity-60"
                        />
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-1.5">
                        <Calendar className="h-3 w-3 text-white/25" />
                        <input
                          type="date"
                          value={r.due}
                          disabled={readOnly}
                          onChange={(e) => {
                            const v = e.target.value
                            if (v && r.start && v < r.start) updateRow(r.id, { due: v, start: v })
                            else updateRow(r.id, { due: v })
                          }}
                          className="bg-transparent text-[13px] text-white/60 outline-none disabled:opacity-60"
                        />
                      </div>
                    </td>
                    {fields.map((f) => (
                      <td key={f.id} className="max-w-[180px] px-3 py-3">
                        <CellEditor def={f} value={r.cells[f.id]} readOnly={readOnly} onChange={(v) => updateCell(r.id, f.id, v)} relationRows={f.targetDocId ? targetRows[f.targetDocId] : undefined} onEnsureRelationRows={() => ensureTargetRows(f.targetDocId)} people={people} agents={agents} />
                      </td>
                    ))}
                    <td className="px-2 py-3 text-right">
                      <button onClick={() => setSelectedId(r.id)} title="Open row detail" className="rounded-full bg-white/[0.06] px-2 py-1 text-[11px] text-white/50 hover:bg-white/[0.10] hover:text-white/80">
                        Open
                      </button>
                    </td>
                  </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {!readOnly && (
            <button
              onClick={addRow}
              className="flex w-full items-center gap-2 border-t border-line px-4 py-3 text-left text-[13px] text-white/40 hover:bg-white/[0.02] hover:text-white/60"
            >
              <Plus className="h-3.5 w-3.5" />
              New row
            </button>
          )}
        </div>
      ) : view === "kanban" ? (
        <>
          <div className="mb-3 flex items-center gap-1 rounded-full bg-white/[0.04] p-1 self-start">
            {(["status", "assignee", "priority"] as const).map((g) => (
              <button
                key={g}
                onClick={() => { setGroupBy(g); setQuickStatus(null); setQuickTitle(""); setQuickLane(null) }}
                title={g === "status" ? "Group by status" : g === "assignee" ? "Group by assignee (workload)" : "Group by priority"}
                className={`rounded-full px-3 py-1 text-[12px] font-medium capitalize transition ${groupBy === g ? "bg-white/[0.12] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]" : "text-white/40 hover:text-white/70"}`}
              >
                {g === "assignee" ? "Workload" : g}
              </button>
            ))}
          </div>
          {groupBy === "status" && (
          <div className="mb-3 flex items-center gap-1 self-start rounded-full bg-white/[0.04] p-1">
            {(["none", "assignee", "priority"] as const).map((l) => (
              <button
                key={l}
                onClick={() => { setLaneBy(l); setQuickStatus(null); setQuickTitle(""); setQuickLane(null) }}
                title={l === "none" ? "No swimlanes" : l === "assignee" ? "Swimlanes by assignee" : "Swimlanes by priority"}
                className={`rounded-full px-3 py-1 text-[12px] transition ${laneBy === l ? "bg-white/[0.12] font-medium text-white" : "text-white/40 hover:text-white/70"}`}
              >
                {l === "none" ? "No lanes" : l === "assignee" ? "Assignee lanes" : "Priority lanes"}
              </button>
            ))}
          </div>
          )}
          <div className="mb-3 flex items-center gap-2 self-start">
            <button
              onClick={() => setHideEmpty((v) => !v)}
              title="Hide empty columns (slim drop zones remain)"
              className={`rounded-full border px-3 py-1 text-[12px] transition ${hideEmpty ? "border-transparent bg-[#48484f] font-medium text-white" : "border-line bg-white/[0.04] text-white/40 hover:text-white/70"}`}
            >
              Hide empty
            </button>
          </div>
          {swimlanes().map((lane) => {
            const laneRows = laneBy === "none" || groupBy !== "status" ? filtered : filtered.filter((r) => inLane(r, lane.key))
            return (
            <div key={lane.key || "__all__"} className={laneBy !== "none" && groupBy === "status" ? "mb-5 last:mb-0" : ""}>
              {laneBy !== "none" && groupBy === "status" && (
                <div className="mb-2 flex items-center gap-2 px-1">
                  {laneBy === "assignee" ? <User className="h-3 w-3 text-white/40" /> : null}
                  <span className="text-[12px] font-medium text-white/60">{lane.label || "Unassigned"}</span>
                  <span className="rounded-full bg-white/[0.06] px-1.5 py-0.5 text-[11px] font-medium text-white/40">{laneRows.length}</span>
                </div>
              )}
          <div className="grid auto-cols-[minmax(220px,1fr)] grid-flow-col gap-4 overflow-x-auto pb-2">
          {boardColumns().map(({ key: s, label }) => {
            const inCol = laneRows.filter((r) => inColumn(r, s))
            const limit = groupBy === "status" ? wip[s] : undefined
            const over = limit !== undefined && inCol.length > limit
            // Hide-empty: collapse zero-card columns to a slim drop zone so
            // cards can still be dragged in and WIP state stays visible.
            if (hideEmpty && inCol.length === 0) {
              return (
                <div
                  key={s || "__unassigned__"}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => onDropKanban(e, s)}
                  title={`Drop here for ${label}`}
                  className="flex min-w-[64px] flex-col items-center gap-2 rounded-[14px] border border-dashed border-white/10 bg-transparent p-2"
                >
                  <span className="truncate text-[10px] font-medium uppercase tracking-wider text-white/25" style={{ writingMode: "vertical-rl" }}>{label}</span>
                  {!readOnly && (
                    quickStatus === s && (laneBy === "none" || groupBy !== "status" || quickLane === lane.key) ? (
                      <div className="flex w-full flex-col gap-1.5 rounded-[12px] border border-white/15 bg-white/[0.03] p-2">
                        <input
                          autoFocus
                          value={quickTitle}
                          onChange={(e) => setQuickTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") quickAddRow()
                            if (e.key === "Escape") { setQuickStatus(null); setQuickTitle(""); setQuickLane(null) }
                          }}
                          placeholder={`New…`}
                          className="w-full bg-transparent px-1 py-1 text-[12px] text-white/80 placeholder:text-white/25 outline-none"
                        />
                        <button onClick={quickAddRow} disabled={!quickTitle.trim()} className="rounded-full bg-[#48484f] px-2 py-1 text-[11px] font-medium text-white hover:bg-[#55555d] disabled:opacity-40">
                          Add
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={() => { setQuickStatus(s); setQuickTitle(""); setQuickLane(lane.key) }}
                        title={`Add in ${label}`}
                        className="rounded-full bg-white/[0.06] p-1 text-white/40 hover:text-white/70"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    )
                  )}
                </div>
              )
            }
            return (
            <div
              key={s || "__unassigned__"}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => onDropKanban(e, s)}
              className={`min-w-[220px] rounded-[14px] border p-3 ${over ? "border-amber-500/30 bg-amber-500/[0.03]" : "border-line bg-white/[0.02]"}`}
            >
              <div className="mb-3 flex items-center gap-2 px-1">
                {groupBy === "status" ? (
                  <span className={`h-2 w-2 rounded-full ${dotOf(s)}`} />
                ) : groupBy === "assignee" ? (
                  <User className="h-3 w-3 text-white/40" />
                ) : null}
                <span className="truncate text-[12px] font-medium uppercase tracking-wider text-white/60">{label}</span>
                {groupBy === "status" ? (
                <button
                  onClick={() => editWipLimit(s)}
                  title={limit ? `WIP limit ${limit} — click to change` : "Set WIP limit"}
                  className={`shrink-0 rounded-full px-1.5 py-0.5 text-[11px] font-medium ${over ? "bg-amber-500/15 text-amber-300" : "bg-white/[0.06] text-white/40 hover:text-white/70"}`}
                >
                  {inCol.length}{limit ? `/${limit}` : ""}
                </button>
                ) : (
                <span className="shrink-0 rounded-full bg-white/[0.06] px-1.5 py-0.5 text-[11px] font-medium text-white/40">
                  {inCol.length}
                </span>
                )}
                {over && <span className="text-[10px] font-medium uppercase tracking-wider text-amber-300/80">over wip</span>}
              </div>
              <div className="flex flex-col gap-2.5">
                {inCol.map((r) => {
                    const kids = childrenOf(r.id).length
                    const progress = kids > 0 ? subtaskProgress(displayRows, r.id, statuses) : null
                    const parent = parentOf(r)
                    const waiting = isClosedStatus(statuses, r.status) ? [] : openBlockers(displayRows, r, statuses)
                    return (
                    <div
                      key={r.id}
                      draggable={!readOnly}
                      onDragStart={(e) => {
                        e.dataTransfer.setData("text/plain", r.id)
                        // Person columns: the drop swaps THIS column's person for the target.
                        e.dataTransfer.setData("application/x-aivory-from", s)
                      }}
                      className="group cursor-grab rounded-[12px] border border-line bg-surface-1 p-4 shadow-sm transition hover:border-white/10 active:cursor-grabbing"
                    >
                      {parent && (
                        <button
                          type="button"
                          onClick={() => setSelectedId(parent.id)}
                          title="Open the parent task"
                          className="mb-1 flex max-w-full items-center gap-1 truncate text-[11px] text-white/35 hover:text-white/60"
                        >
                          <CornerDownRight className="h-3 w-3 shrink-0" />
                          <span className="truncate">{parent.title || "Untitled"}</span>
                        </button>
                      )}
                      <div className="flex items-start justify-between gap-2">
                        <button onClick={() => setSelectedId(r.id)} className="min-w-0 flex-1 text-left text-[13.5px] font-medium leading-snug text-white/85 hover:text-white">
                          {r.title || "Untitled"}
                        </button>
                        <span className="flex shrink-0 items-center gap-1">
                          <button onClick={() => setSelectedId(r.id)} title="Open detail" className="rounded-full bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-white/50 opacity-0 hover:bg-white/[0.10] group-hover:opacity-100">Open</button>
                          {!readOnly && (
                            <button
                              onClick={() => deleteRow(r.id)}
                              title="Delete card"
                              className="shrink-0 rounded px-1 text-[12px] text-white/20 opacity-0 hover:text-white/60 group-hover:opacity-100"
                            >
                              ✕
                            </button>
                          )}
                        </span>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <PriorityPill p={r.priority} />
                        {groupBy !== "status" && <StatusPill s={r.status} statuses={statuses} />}
                        {progress && (
                          <span
                            title={`${progress.done} of ${progress.total} sub-tasks done`}
                            className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[11px] ${progress.done === progress.total ? "bg-emerald-500/10 text-emerald-300" : "bg-white/[0.06] text-white/50"}`}
                          >
                            <ListChecks className="h-3 w-3" />
                            {progress.done}/{progress.total}
                          </span>
                        )}
                        {waiting.length > 0 && (
                          <span
                            title={`Waiting on ${waiting.map((b) => `“${b.title || "Untitled"}”`).join(", ")}`}
                            className="inline-flex items-center gap-1 rounded-full bg-red-500/10 px-1.5 py-0.5 text-[11px] text-red-300"
                          >
                            <Ban className="h-3 w-3" />
                            Blocked
                          </span>
                        )}
                        {(groupBy !== "assignee" || r.assignees.length > 1) && r.assignees.length > 0 && (
                          <span className="ml-auto" title={namesOf(r.assignees, people)}>
                            <AvatarStack list={r.assignees} people={people} size={20} />
                          </span>
                        )}
                        {r.assignees.length === 0 && r.unlinked && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-white/[0.06] px-2 py-0.5 text-[11px] italic text-white/40" title="Not linked to a room member">
                            <User className="h-3 w-3" />
                            {r.unlinked}
                          </span>
                        )}
                      </div>
                      {personFields.some((f) => cellPeople(r.cells[f.id]).length > 0) && (
                        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                          {personFields.map((f) => {
                            const list = cellPeople(r.cells[f.id])
                            if (list.length === 0) return null
                            return (
                              <span key={f.id} className="inline-flex items-center gap-1.5 text-[11px] text-white/35" title={`${f.name}: ${namesOf(list, people)}`}>
                                {f.name}
                                <AvatarStack list={list} people={people} size={16} />
                              </span>
                            )
                          })}
                        </div>
                      )}
                      {(r.due || r.start) && (
                        <div className={`mt-2 flex items-center gap-1 text-[11px] ${isOverdue(r, statuses) ? "font-medium text-red-300" : "text-white/35"}`}>
                          <Calendar className="h-3 w-3" />
                          {r.start && r.due && r.start !== r.due
                            ? `${new Date(r.start).toLocaleDateString("en-GB")} → ${new Date(r.due).toLocaleDateString("en-GB")}`
                            : new Date(r.due || r.start).toLocaleDateString("en-GB")}
                          {isOverdue(r, statuses) && <span className="uppercase tracking-wider">· overdue</span>}
                        </div>
                      )}
                    </div>
                    )
                  })}
                {!readOnly && (
                  quickStatus === s && (laneBy === "none" || groupBy !== "status" || quickLane === lane.key) ? (
                    <div className="flex items-center gap-1.5 rounded-[12px] border border-white/15 bg-white/[0.03] p-2">
                      <input
                        autoFocus
                        value={quickTitle}
                        onChange={(e) => setQuickTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") quickAddRow()
                          if (e.key === "Escape") { setQuickStatus(null); setQuickTitle(""); setQuickLane(null) }
                        }}
                        placeholder={`New in ${s || "Unassigned"}…`}
                        className="min-w-0 flex-1 bg-transparent px-1.5 py-1 text-[12px] text-white/80 placeholder:text-white/25 outline-none"
                      />
                      <button onClick={quickAddRow} disabled={!quickTitle.trim()} className="rounded-full bg-[#48484f] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#55555d] disabled:opacity-40">
                        Add
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => { setQuickStatus(s); setQuickTitle(""); setQuickLane(lane.key) }}
                      className="flex items-center justify-center gap-1.5 rounded-[12px] border border-dashed border-white/10 py-2.5 text-[12px] text-white/30 hover:border-white/15 hover:bg-white/[0.02] hover:text-white/50"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      New
                    </button>
                  )
                )}
              </div>
            </div>
          )
          })}
          </div>
            </div>
            )
          })}
        </>
      ) : (
        <div className="rounded-[14px] border border-line bg-surface-1 p-4">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-[13px] font-medium text-white/80">{monthName}</span>
            <span className="text-[11px] text-white/30">{filtered.filter((r) => r.due || r.start).length} dated</span>
          </div>
          <div className="grid grid-cols-7 gap-1 text-[11px]">
            {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
              <div key={d} className="py-1 text-center font-medium uppercase tracking-wider text-white/25">
                {d}
              </div>
            ))}
            {Array.from({ length: firstDow === 0 ? 6 : firstDow - 1 }).map((_, i) => (
              <div key={`e-${i}`} className="h-[88px] rounded-[10px] bg-transparent" />
            ))}
            {days.map((d) => {
              const iso = `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`
              const items = filtered.filter((r) => spanDays(r).includes(iso))
              return (
                <div
                  key={d}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => onDropDay(e, iso)}
                  className="min-h-[88px] rounded-[10px] border border-line bg-white/[0.02] p-1.5"
                >
                  <div className="text-[11px] font-medium text-white/40">{d}</div>
                  <div className="mt-1 flex flex-col gap-1">
                    {items.map((r) => {
                      const span = spanDays(r)
                      const isFirst = span[0] === iso
                      // First day shows the title pill; continuation days show
                      // a slim status bar so multi-day spans read as one block.
                      return isFirst ? (
                        <div
                          key={r.id}
                          draggable={!readOnly}
                          onDragStart={(e) => e.dataTransfer.setData("text/plain", r.id)}
                          onClick={() => setSelectedId(r.id)}
                          title={span.length > 1 ? `Open row detail · ${span.length}-day span` : "Open row detail"}
                          className="truncate rounded-full bg-[#48484f] px-2 py-0.5 text-[11px] font-medium text-white hover:bg-[#55555d]"
                        >
                          {r.title || "Untitled"}{span.length > 1 ? ` · ${span.length}d` : ""}
                        </div>
                      ) : (
                        <div
                          key={r.id}
                          draggable={!readOnly}
                          onDragStart={(e) => e.dataTransfer.setData("text/plain", r.id)}
                          onClick={() => setSelectedId(r.id)}
                          title={`${r.title || "Untitled"} (continues)`}
                          className={`h-1.5 rounded-full opacity-70 ${dotOf(r.status)}`}
                        />
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>
          {filtered.filter((r) => !r.due && !r.start).length > 0 && (
            <div
              className="mt-4 border-t border-line pt-3"
              onDragOver={(e) => e.preventDefault()}
              onDrop={onDropUndated}
            >
              <div className="mb-2 text-[11px] font-medium uppercase tracking-wider text-white/30">Undated — drop here to unschedule</div>
              <div className="flex flex-wrap gap-1.5">
                {filtered
                  .filter((r) => !r.due && !r.start)
                  .map((r) => (
                    <span
                      key={r.id}
                      draggable={!readOnly}
                      onDragStart={(e) => e.dataTransfer.setData("text/plain", r.id)}
                      onClick={() => setSelectedId(r.id)}
                      title="Open row detail"
                      className="cursor-grab rounded-full border border-line bg-white/[0.04] px-2.5 py-1 text-[11px] text-white/60 hover:bg-white/[0.08] active:cursor-grabbing"
                    >
                      {r.title || "Untitled"}
                    </span>
                  ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Row detail drawer — AppFlowy-style: click a row/card to edit description & thread comments */}
      {selectedRow && (
        <div className="glass-scrim fixed inset-0 z-40 flex justify-end bg-black/40 backdrop-blur-[2px]" onClick={() => setSelectedId(null)}>
          <div onClick={(e) => e.stopPropagation()} className="glass-panel flex h-full w-full max-w-[420px] flex-col border-l border-line bg-[#1a1a18] shadow-2xl">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <span className="text-[12px] font-medium uppercase tracking-wider text-white/40">Row detail</span>
              <span className="flex items-center gap-1.5">
                {!readOnly && selfRef && (
                  <button
                    type="button"
                    onClick={() => toggleFollow(selectedRow)}
                    aria-pressed={following}
                    title={following ? "You get notified about comments, Done and due date changes" : "Get notified about comments, Done and due date changes"}
                    className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] transition-colors ${following ? "bg-white/[0.06] text-white/70 hover:bg-white/[0.10]" : "border border-line text-white/50 hover:text-white/80"}`}
                  >
                    {following ? <BellOff className="h-3 w-3" /> : <Bell className="h-3 w-3" />}
                    {following ? "Unfollow" : "Follow"}
                  </button>
                )}
                {selectedRow.followers.length > 0 && (
                  <span title={`Followers: ${namesOf(selectedRow.followers, people)}`}>
                    <AvatarStack list={selectedRow.followers} people={people} size={20} max={3} />
                  </span>
                )}
                <button onClick={() => setSelectedId(null)} className="rounded-full bg-white/[0.06] px-3 py-1 text-[12px] text-white/60 hover:bg-white/[0.10]">Close</button>
              </span>
            </div>
            <div className="flex-1 overflow-y-auto p-4">
              <label className="block text-[11px] uppercase tracking-wider text-white/30">Title</label>
              <input
                value={selectedRow.title}
                disabled={readOnly}
                onChange={(e) => updateRow(selectedRow.id, { title: e.target.value })}
                placeholder="Untitled"
                className="mt-1 w-full rounded-xl border border-line bg-white/[0.04] px-3 py-2 text-[13px] text-white/85 outline-none placeholder:text-white/25 disabled:opacity-60"
              />
              <div className="mt-4 grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-[11px] uppercase tracking-wider text-white/30">Status</span>
                  <select value={selectedRow.status} disabled={readOnly} onChange={(e) => updateRow(selectedRow.id, { status: e.target.value })} className="mt-1 w-full rounded-xl border border-line bg-white/[0.04] px-2.5 py-2 text-[12px] text-white/70 outline-none disabled:opacity-60">
                    {statusOptions(selectedRow.status).map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                </label>
                <label className="block">
                  <span className="text-[11px] uppercase tracking-wider text-white/30">Priority</span>
                  <select value={selectedRow.priority as string} disabled={readOnly} onChange={(e) => updateRow(selectedRow.id, { priority: e.target.value as Row["priority"] })} className="mt-1 w-full rounded-xl border border-line bg-white/[0.04] px-2.5 py-2 text-[12px] text-white/70 outline-none disabled:opacity-60">
                    {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
                  </select>
                </label>
                <div className="col-span-2">
                  <span className="text-[11px] uppercase tracking-wider text-white/30">Assignees</span>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    {selectedRow.assignees.map((p) => (
                      <span key={personKey(p)} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white/[0.04] py-0.5 pl-0.5 pr-2 text-[12px] text-white/70">
                        <PersonAvatar person={p} people={people} size={20} />
                        {nameOf(p, people)}
                        {p.kind === "agent" && <span className="text-[10px] uppercase tracking-wider text-white/30">agent</span>}
                        {!readOnly && (
                          <button
                            type="button"
                            onClick={() => setAssignees(selectedRow, selectedRow.assignees.filter((x) => personKey(x) !== personKey(p)))}
                            title={`Unassign ${nameOf(p, people)}`}
                            className="ml-0.5 text-white/30 hover:text-white/70"
                          >
                            ✕
                          </button>
                        )}
                      </span>
                    ))}
                    {selectedRow.assignees.length === 0 && selectedRow.unlinked && (
                      <span className="rounded-full border border-dashed border-white/10 px-2 py-0.5 text-[12px] italic text-white/40" title="Not linked to a room member">
                        {selectedRow.unlinked}
                      </span>
                    )}
                    {!readOnly && (
                      <PeoplePicker
                        value={selectedRow.assignees}
                        onChange={(next) => setAssignees(selectedRow, next)}
                        people={people}
                        agents={agents}
                        unlinked={selectedRow.unlinked}
                        className="inline-flex items-center gap-1 rounded-full border border-dashed border-white/15 px-2.5 py-1 text-[12px] text-white/45 hover:text-white/75"
                      >
                        <Plus className="h-3 w-3" /> {selectedRow.assignees.length === 0 ? "Assign" : "Add"}
                      </PeoplePicker>
                    )}
                    {readOnly && selectedRow.assignees.length === 0 && !selectedRow.unlinked && <span className="text-[12px] text-white/25">—</span>}
                  </div>
                </div>
                <div className="col-span-2">
                  <span className="text-[11px] uppercase tracking-wider text-white/30">Owner</span>
                  <div className="mt-1 flex items-center gap-2">
                    <PeoplePicker
                      single
                      value={selectedRow.owner ? [selectedRow.owner] : []}
                      onChange={(next) => setOwner(selectedRow, next[0] ?? null)}
                      people={people}
                      agents={[]}
                      readOnly={readOnly}
                      title={readOnly ? undefined : "Who is accountable for this task"}
                      className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white/[0.04] py-0.5 pl-0.5 pr-2.5 text-[12px] text-white/70 hover:bg-white/[0.07] disabled:hover:bg-white/[0.04]"
                    >
                      {selectedRow.owner ? (
                        <>
                          <PersonAvatar person={selectedRow.owner} people={people} size={20} />
                          {nameOf(selectedRow.owner, people)}
                        </>
                      ) : (
                        <span className="px-2 py-0.5 text-white/35">No owner</span>
                      )}
                    </PeoplePicker>
                    {selectedRow.createdBy && (
                      <span className="text-[11px] text-white/30">
                        Created by {nameOf(selectedRow.createdBy, people)}
                        {selectedRow.createdAt ? ` · ${new Date(selectedRow.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}` : ""}
                      </span>
                    )}
                  </div>
                </div>
                {(drawerParent || (!readOnly && drawerKids.length === 0)) && (
                    <div className="col-span-2">
                      <span className="text-[11px] uppercase tracking-wider text-white/30">Sub-task of</span>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        {drawerParent ? (
                          <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-line bg-white/[0.04] px-2 py-0.5 text-[12px] text-white/70">
                            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotOf(drawerParent.status)}`} />
                            <button type="button" onClick={() => setSelectedId(drawerParent.id)} className="max-w-[260px] truncate hover:underline">
                              {drawerParent.title || "Untitled"}
                            </button>
                            {!readOnly && (
                              <button type="button" onClick={() => setParent(selectedRow, null)} title="Make it a top-level task" className="ml-0.5 text-white/30 hover:text-white/70">
                                ✕
                              </button>
                            )}
                          </span>
                        ) : (
                          <TaskRowPicker
                            candidates={parentCandidates(selectedRow)}
                            onPick={(pid) => setParent(selectedRow, pid)}
                            label="Find the parent task"
                            className="inline-flex items-center gap-1 rounded-full border border-dashed border-white/15 px-2.5 py-1 text-[12px] text-white/45 hover:text-white/75"
                          >
                            <Plus className="h-3 w-3" /> Set parent
                          </TaskRowPicker>
                        )}
                      </div>
                    </div>
                )}
                <div className="col-span-2">
                  <span className="text-[11px] uppercase tracking-wider text-white/30">Blocked by</span>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    {selectedRow.blockedBy.map((bid) => {
                      const b = rowById.get(bid)
                      if (!b) return null
                      const done = isClosedStatus(statuses, b.status)
                      return (
                        <span
                          key={bid}
                          className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-2 py-0.5 text-[12px] ${done ? "border-line bg-white/[0.03] text-white/40" : "border-red-500/20 bg-red-500/10 text-red-200"}`}
                        >
                          <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotOf(b.status)}`} />
                          <button type="button" onClick={() => setSelectedId(b.id)} className={`max-w-[220px] truncate hover:underline ${done ? "line-through" : ""}`}>
                            {b.title || "Untitled"}
                          </button>
                          <span className="text-[10px] uppercase tracking-wider opacity-60">{b.status}</span>
                          {!readOnly && (
                            <button type="button" onClick={() => removeBlocker(selectedRow, bid)} title="Remove blocker" className="ml-0.5 opacity-50 hover:opacity-100">
                              ✕
                            </button>
                          )}
                        </span>
                      )
                    })}
                    {!readOnly && selectedRow.blockedBy.length < MAX_BLOCKED_BY && (
                      <TaskRowPicker
                        candidates={blockerCandidates(selectedRow)}
                        onPick={(bid) => addBlocker(selectedRow, bid)}
                        label="Find a task this waits on"
                        className="inline-flex items-center gap-1 rounded-full border border-dashed border-white/15 px-2.5 py-1 text-[12px] text-white/45 hover:text-white/75"
                      >
                        <Plus className="h-3 w-3" /> Add
                      </TaskRowPicker>
                    )}
                    {readOnly && !selectedRow.blockedBy.some((b) => rowById.has(b)) && <span className="text-[12px] text-white/25">—</span>}
                  </div>
                  {drawerBlocking.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1 text-[11px] text-white/35">
                        <span>Blocking</span>
                        {drawerBlocking.map((w, i) => (
                          <button key={w.id} type="button" onClick={() => setSelectedId(w.id)} className="max-w-[200px] truncate text-white/50 hover:text-white/80 hover:underline">
                            {w.title || "Untitled"}
                            {i < drawerBlocking.length - 1 ? "," : ""}
                          </button>
                        ))}
                      </div>
                  )}
                </div>
                <label className="block">
                  <span className="text-[11px] uppercase tracking-wider text-white/30">Start</span>
                  <input
                    type="date"
                    value={selectedRow.start}
                    disabled={readOnly}
                    onChange={(e) => {
                      const v = e.target.value
                      // Invariant start <= due: push due forward when start overtakes it.
                      if (v && selectedRow.due && v > selectedRow.due) updateRow(selectedRow.id, { start: v, due: v })
                      else updateRow(selectedRow.id, { start: v })
                    }}
                    className="mt-1 w-full rounded-xl border border-line bg-white/[0.04] px-3 py-2 text-[12px] text-white/60 outline-none disabled:opacity-60"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] uppercase tracking-wider text-white/30">Due</span>
                  <input
                    type="date"
                    value={selectedRow.due}
                    disabled={readOnly}
                    onChange={(e) => {
                      const v = e.target.value
                      // Invariant start <= due: pull start back when due moves before it.
                      if (v && selectedRow.start && v < selectedRow.start) updateRow(selectedRow.id, { due: v, start: v })
                      else updateRow(selectedRow.id, { due: v })
                    }}
                    className="mt-1 w-full rounded-xl border border-line bg-white/[0.04] px-3 py-2 text-[12px] text-white/60 outline-none disabled:opacity-60"
                  />
                </label>
              </div>
              <label className="mt-4 block">
                <span className="text-[11px] uppercase tracking-wider text-white/30">Description</span>
                <textarea value={selectedRow.description} disabled={readOnly} onChange={(e) => updateRow(selectedRow.id, { description: e.target.value })} placeholder="Add details…" rows={4} className="mt-1 w-full rounded-xl border border-line bg-white/[0.04] px-3 py-2 text-[13px] text-white/70 outline-none placeholder:text-white/25 disabled:opacity-60" />
              </label>

              {!drawerParent && !(readOnly && drawerKids.length === 0) && (
                  <div className="mt-4">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] uppercase tracking-wider text-white/30">Sub-tasks{drawerProgress.total > 0 ? ` ${drawerProgress.done}/${drawerProgress.total}` : ""}</span>
                      {drawerProgress.total > 0 && (
                        <span className="h-1 flex-1 overflow-hidden rounded-full bg-white/[0.06]">
                          <span className="block h-full rounded-full bg-emerald-400/70" style={{ width: `${Math.round((drawerProgress.done / drawerProgress.total) * 100)}%` }} />
                        </span>
                      )}
                    </div>
                    <div className="mt-1.5 flex flex-col gap-0.5">
                      {drawerKids.map((k) => {
                        const kWaiting = isClosedStatus(statuses, k.status) ? [] : openBlockers(displayRows, k, statuses)
                        return (
                          <div key={k.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-white/[0.03]">
                            <input
                              type="checkbox"
                              checked={isDoneStatus(statuses, k.status)}
                              disabled={readOnly}
                              onChange={() => updateRow(k.id, { status: isDoneStatus(statuses, k.status) ? defaultStatus(statuses) : (firstStatusOf(statuses, "done") ?? k.status) })}
                              aria-label={`Mark “${k.title || "Untitled"}” ${isDoneStatus(statuses, k.status) ? "not done" : "done"}`}
                              className="h-3.5 w-3.5 shrink-0 accent-emerald-400"
                            />
                            <button
                              type="button"
                              onClick={() => setSelectedId(k.id)}
                              className={`min-w-0 flex-1 truncate text-left text-[12.5px] ${isClosedStatus(statuses, k.status) ? "text-white/35 line-through" : "text-white/75 hover:text-white"}`}
                            >
                              {k.title || "Untitled"}
                            </button>
                            {kWaiting.length > 0 && (
                              <span title={`Waiting on ${kWaiting.map((b) => `“${b.title || "Untitled"}”`).join(", ")}`} className="shrink-0 text-red-300">
                                <Ban className="h-3 w-3" />
                              </span>
                            )}
                            {k.assignees.length > 0 && <AvatarStack list={k.assignees} people={people} size={18} />}
                          </div>
                        )
                      })}
                    </div>
                    {!readOnly && (
                      <div className="mt-1 flex items-center gap-2 rounded-lg px-2 py-1">
                        <Plus className="h-3.5 w-3.5 shrink-0 text-white/30" />
                        <input
                          value={subDraftText}
                          onChange={(e) => setSubDraft({ parentId: selectedRow.id, text: e.target.value })}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") addSubtask(selectedRow)
                            if (e.key === "Escape") setSubDraft({ parentId: selectedRow.id, text: "" })
                          }}
                          placeholder="Add sub-task…"
                          className="min-w-0 flex-1 bg-transparent text-[12.5px] text-white/80 placeholder:text-white/25 outline-none"
                        />
                        {subDraftText.trim() && (
                          <button type="button" onClick={() => addSubtask(selectedRow)} className="rounded-full bg-[#48484f] px-2.5 py-0.5 text-[11px] font-medium text-white hover:bg-[#55555d]">
                            Add
                          </button>
                        )}
                      </div>
                    )}
                  </div>
              )}

              {fields.length > 0 && (
                <div className="mt-4">
                  <span className="text-[11px] uppercase tracking-wider text-white/30">Custom fields</span>
                  <div className="mt-2 flex flex-col gap-2.5">
                    {fields.map((f) => (
                      <label key={f.id} className="block rounded-xl border border-line bg-white/[0.02] px-3 py-2">
                        <span className="mb-1 block text-[11px] text-white/40">{f.name} <span className="text-white/20">· {f.type}</span>{f.requiredForDone && <span className="ml-1 text-white/30" title="Required before Done">· required for Done</span>}</span>
                        <CellEditor def={f} value={selectedRow.cells[f.id]} readOnly={readOnly} onChange={(v) => updateCell(selectedRow.id, f.id, v)} relationRows={f.targetDocId ? targetRows[f.targetDocId] : undefined} onEnsureRelationRows={() => ensureTargetRows(f.targetDocId)} people={people} agents={agents} />
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <div className="mt-6 border-t border-line pt-4">
                <div role="tablist" aria-label="Task conversation" className="flex items-center gap-1">
                  {(["comments", "activity"] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      role="tab"
                      aria-selected={drawerTab === t}
                      onClick={() => setDrawerTab(t)}
                      className={`rounded-full px-3 py-1 text-[12px] font-medium transition-colors ${drawerTab === t ? "bg-white/[0.1] text-white" : "text-white/45 hover:text-white/75"}`}
                    >
                      {t === "comments" ? `Comments${selectedRow.comments.length ? ` · ${selectedRow.comments.length}` : ""}` : "Activity"}
                    </button>
                  ))}
                </div>
                {drawerTab === "comments" ? (
                  <>
                    <div className="mt-3 flex flex-col gap-2">
                      {selectedRow.comments.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-white/10 py-6 text-center text-[12px] text-white/30">No comments yet.</div>
                      ) : (
                        selectedRow.comments.map((c) => (
                          <div key={c.id} className="rounded-xl border border-line bg-white/[0.03] px-3 py-2.5">
                            <div className="flex items-center justify-between text-[11px] text-white/30">
                              <span className="flex items-center gap-1.5 font-medium text-white/50">
                                {c.authorRef && <PersonAvatar person={c.authorRef} people={people} size={16} />}
                                {c.authorRef ? nameOf(c.authorRef, people) : c.author}
                              </span>
                              <span>{new Date(c.at).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
                            </div>
                            <div className="mt-1 text-[12px] leading-relaxed text-white/75">
                              <CommentText text={c.text} people={people} />
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                    {!readOnly && <CommentComposer people={people} agents={agents} onSend={addComment} />}
                  </>
                ) : (
                  <div className="mt-3">
                    <TaskActivity docId={docId} rowId={selectedRow.id} people={people} refreshKey={activityTick} />
                  </div>
                )}
                {!readOnly && (
                  <button
                    onClick={async () => {
                      const name = window.prompt("Template name", selectedRow.title ? `${selectedRow.title} template` : "My template")
                      if (!name || !name.trim()) return
                      const tpl: DbTemplate = { id: `tpl-${Date.now().toString(36)}`, name: name.trim().slice(0, 24), title: selectedRow.title, status: selectedRow.status, priority: selectedRow.priority, assignee: selectedRow.assignee, start: selectedRow.start, due: selectedRow.due, description: selectedRow.description }
                      await persistTemplates([...templates, tpl].slice(0, 10))
                    }}
                    className="mt-4 w-full rounded-full border border-violet-500/20 bg-violet-500/10 py-2 text-[12px] text-violet-300 hover:bg-violet-500/15"
                  >
                    Save as template
                  </button>
                )}
                {!readOnly && templates.length > 0 && (
                  <div className="mt-2">
                    <div className="text-[11px] uppercase tracking-wider text-white/30">Templates · {templates.length}</div>
                    <div className="mt-1.5 flex flex-col gap-1">
                      {templates.map((t) => (
                        <div key={t.id} className="flex items-center justify-between rounded-xl border border-line bg-white/[0.03] px-3 py-2">
                          <span className="truncate text-[12px] text-white/70">{t.name}</span>
                          <span className="flex items-center gap-1">
                            <button onClick={() => applyTemplate(t)} className="rounded-full bg-[#48484f] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#55555d]">Use</button>
                            <button
                              onClick={async () => {
                                const next = templates.filter((x) => x.id !== t.id)
                                await persistTemplates(next)
                              }}
                              className="rounded-full p-1 text-white/30 hover:bg-white/[0.06] hover:text-white/60"
                              title="Delete template"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {!readOnly && (
                  <button onClick={() => { if (childrenOf(selectedRow.id).length > 0) deleteRow(selectedRow.id); else if (confirm("Delete this row?")) { deleteRow(selectedRow.id); setSelectedId(null) } }} className="mt-4 w-full rounded-full border border-red-500/20 bg-red-500/10 py-2 text-[12px] text-red-300 hover:bg-red-500/15">Delete row</button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Deleting a parent: its sub-tasks go with it, or stay as top-level tasks. */}
      {pendingTarget && (
          <div className="glass-scrim fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]" onClick={() => setPendingDelete(null)}>
            <div
              role="alertdialog"
              aria-label="Delete task with sub-tasks"
              onClick={(e) => e.stopPropagation()}
              className="glass-panel w-full max-w-[400px] rounded-2xl border border-line bg-[#1a1a18] p-5 shadow-2xl"
            >
              <div className="text-[14px] font-medium text-white/85">Delete “{pendingTarget.title || "Untitled"}”?</div>
              <p className="mt-1.5 text-[12.5px] leading-relaxed text-white/50">
                It has {pendingKids} sub-task{pendingKids === 1 ? "" : "s"}. Delete {pendingKids === 1 ? "it" : "them"} too, or keep {pendingKids === 1 ? "it" : "them"} as separate tasks?
              </p>
              <div className="mt-4 flex flex-col gap-2">
                <button onClick={() => removeRows(pendingTarget.id, "delete")} className="rounded-full border border-red-500/20 bg-red-500/10 py-2 text-[12px] text-red-300 hover:bg-red-500/15">
                  Delete task and {pendingKids} sub-task{pendingKids === 1 ? "" : "s"}
                </button>
                <button onClick={() => removeRows(pendingTarget.id, "keep")} className="rounded-full border border-line bg-white/[0.04] py-2 text-[12px] text-white/75 hover:bg-white/[0.08]">
                  Delete task, keep sub-tasks
                </button>
                <button onClick={() => setPendingDelete(null)} className="rounded-full py-2 text-[12px] text-white/45 hover:text-white/75">
                  Cancel
                </button>
              </div>
            </div>
          </div>
      )}

      {/* Template gallery — starters plus saved customs. Save customs from any row's drawer. */}
      {showGallery && (
        <div className="glass-scrim fixed inset-0 z-40 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]" onClick={() => setShowGallery(false)}>
          <div onClick={(e) => e.stopPropagation()} className="glass-panel max-h-[80vh] w-full max-w-[560px] overflow-y-auto rounded-2xl border border-line bg-[#1a1a18] p-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <span className="text-[14px] font-medium text-white/85">Template gallery</span>
              <button onClick={() => setShowGallery(false)} className="rounded-full bg-white/[0.06] px-3 py-1 text-[12px] text-white/60 hover:bg-white/[0.10]">Close</button>
            </div>
            <div className="mt-4 text-[11px] font-medium uppercase tracking-wider text-white/30">Starters</div>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {BUILT_IN_TEMPLATES.map((t) => (
                <div key={t.id} className="rounded-xl border border-line bg-white/[0.02] p-3">
                  <div className="text-[13px] font-medium text-white/80">{t.name}</div>
                  <div className="mt-0.5 text-[11px] text-white/30">{t.priority} priority · {t.status}</div>
                  <button
                    onClick={() => { applyTemplate(t); setShowGallery(false) }}
                    className="mt-2.5 w-full rounded-full bg-[#48484f] px-3 py-1.5 text-[12px] font-medium text-white hover:bg-[#55555d]"
                  >
                    Use template
                  </button>
                </div>
              ))}
            </div>
            <div className="mt-5 text-[11px] font-medium uppercase tracking-wider text-white/30">Yours · {templates.length}</div>
            {templates.length === 0 ? (
              <div className="mt-2 rounded-xl border border-dashed border-white/10 py-5 text-center text-[12px] text-white/30">
                No custom templates — open any row and “Save as template”.
              </div>
            ) : (
              <div className="mt-2 flex flex-col gap-1.5">
                {templates.map((t) => (
                  <div key={t.id} className="group flex items-center justify-between gap-2 rounded-xl border border-line bg-white/[0.02] px-3 py-2">
                    <span className="min-w-0 flex-1 truncate text-[12px] text-white/70">{t.name}</span>
                    <span className="flex shrink-0 items-center gap-1">
                      <button
                        onClick={() => { applyTemplate(t); setShowGallery(false) }}
                        className="rounded-full bg-[#48484f] px-3 py-1 text-[11px] font-medium text-white hover:bg-[#55555d]"
                      >
                        Use
                      </button>
                      <button
                        onClick={() => { void persistTemplates(templates.filter((x) => x.id !== t.id)) }}
                        title="Delete template"
                        className="rounded px-1.5 py-0.5 text-[12px] text-white/20 opacity-0 hover:text-red-300 group-hover:opacity-100"
                      >
                        ✕
                      </button>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
