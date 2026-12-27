/**
 * One activity feed for Logs and Overview: workflow runs read from n8n and
 * approval cases read from Postgres. Nothing here is generated or estimated.
 */
export type ActivityStatus = 'success' | 'failed' | 'running' | 'waiting' | 'canceled' | 'approved' | 'rejected'

export interface ActivityItem {
  id: string
  kind: 'run' | 'approval'
  status: ActivityStatus
  workflowTitle: string | null
  /** n8n execution id */
  reference: string
  /** ISO time the run started or the case was last decided */
  at: string
  durationMs: number | null
}

export interface ActivityFeed {
  items: ActivityItem[]
  /** Workflows whose runs could not be read, so the list may be incomplete */
  unavailable: number
}

export const RUNS_PER_WORKFLOW = 20
export const FEED_LIMIT = 200

export interface RunInput {
  id: string
  status?: string
  finished?: boolean
  startedAt?: string
  stoppedAt?: string
}

export interface ApprovalInput {
  id: string | number
  workflow_id: string
  execution_id: string
  status: string
  decision: { approval_status?: string } | null
  created_at: string | Date
  decided_at: string | Date | null
}

function runStatus(run: RunInput): ActivityStatus {
  switch (run.status) {
    case 'success': return 'success'
    case 'error':
    case 'crashed':
    case 'failed': return 'failed'
    case 'canceled': return 'canceled'
    case 'waiting': return 'waiting'
    case 'running':
    case 'new': return 'running'
  }
  // Older n8n versions send no status, only `finished` and `stoppedAt`
  if (run.finished) return 'success'
  return run.stoppedAt ? 'failed' : 'running'
}

export function fromRun(run: RunInput, workflowTitle: string): ActivityItem | null {
  const start = Date.parse(run.startedAt ?? '')
  if (Number.isNaN(start)) return null
  const stop = Date.parse(run.stoppedAt ?? '')
  const status = runStatus(run)
  return {
    id: `run:${run.id}`,
    kind: 'run',
    status,
    workflowTitle,
    reference: String(run.id),
    at: new Date(start).toISOString(),
    durationMs: Number.isNaN(stop) || status === 'waiting' || status === 'running' ? null : Math.max(0, stop - start),
  }
}

export function fromApproval(row: ApprovalInput, titleOf: (workflowId: string) => string | null): ActivityItem {
  const answer = row.decision?.approval_status
  // `resumed` means the decision reached n8n; the answer itself is in `decision`
  const status: ActivityStatus =
    row.status === 'awaiting_manual_approval' ? 'waiting'
    : row.status === 'failed' ? 'failed'
    : row.status === 'rejected' || answer === 'rejected' ? 'rejected'
    : 'approved'
  return {
    id: `approval:${row.id}`,
    kind: 'approval',
    status,
    workflowTitle: titleOf(row.workflow_id),
    reference: row.execution_id,
    at: new Date(row.decided_at ?? row.created_at).toISOString(),
    durationMs: null,
  }
}

export function sortFeed(items: ActivityItem[]): ActivityItem[] {
  return [...items].sort((a, b) => b.at.localeCompare(a.at)).slice(0, FEED_LIMIT)
}

export function formatWhen(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso))
}

export function formatDuration(ms: number | null): string {
  if (ms === null) return '–'
  if (ms < 1000) return `${ms} ms`
  const seconds = Math.round(ms / 1000)
  if (seconds < 60) return `${seconds} s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes} m ${seconds % 60} s`
  const hours = Math.floor(minutes / 60)
  return hours < 24 ? `${hours} h ${minutes % 60} m` : `${Math.floor(hours / 24)} d ${hours % 24} h`
}
