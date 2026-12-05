import { NextRequest, NextResponse } from 'next/server'
import { requirePaidPlan } from '@/lib/planGate'
import { requireModule } from '@/lib/teamAccess'
import { getAuthUser, type AuthUser } from '@/lib/serverAuth'
import { query } from '@/lib/db'
import { workflowRepository } from '@/lib/workflows/repository'
import { actorFromRequest, resolveWorkflowAccess } from '@/lib/workflows/access'
import { resolveN8nCredentials } from '@/lib/workflows/n8nCredentialsServer'
import { getExecutionsWithCreds } from '@/lib/workflows/n8nClient'
import {
  RUNS_PER_WORKFLOW,
  fromApproval,
  fromRun,
  sortFeed,
  type ActivityItem,
  type ApprovalInput,
} from '@/lib/activity'

export const runtime = 'nodejs'

/** Most recently updated deployed workflows whose runs are read per request */
const MAX_WORKFLOWS = 25

// GET /api/activity — the caller's workflow runs and approval cases, newest first
export async function GET(request: NextRequest) {
  const planGate = await requirePaidPlan(request, 'workflows')
  if (!planGate.ok) return planGate.response

  let user: AuthUser | null = null
  try {
    user = getAuthUser(request)
  } catch (err) {
    console.error('[GET /api/activity] auth misconfiguration', err)
  }
  const actor = await actorFromRequest(request)
  if (!user || !actor) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })

  // Same module gates as the routes that own each source
  const runsDenied = await requireModule(request, 'workflows')
  const approvalsDenied = await requireModule(request, 'console')
  if (runsDenied && approvalsDenied) return runsDenied

  try {
    const visible = workflowRepository.list().filter((w) => resolveWorkflowAccess(w, actor) !== null)
    const titles = new Map<string, string>()
    for (const w of visible) {
      for (const key of [w.id, w.n8n_workflow_id, w.n8nId]) if (key) titles.set(key, w.title)
    }

    const items: ActivityItem[] = []
    let unavailable = 0

    if (!runsDenied) {
      const deployed = visible
        .filter((w) => w.n8n_workflow_id || w.n8nId)
        .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
      unavailable += Math.max(0, deployed.length - MAX_WORKFLOWS)
      const caller = user
      const results = await Promise.allSettled(
        deployed.slice(0, MAX_WORKFLOWS).map(async (w) => {
          const creds = await resolveN8nCredentials(caller, w.n8n_instance === 'aivory' ? 'aivory' : null)
          if (!creds) throw new Error('no n8n credentials')
          const runs = await getExecutionsWithCreds(
            { instanceUrl: creds.instanceUrl, apiKey: creds.apiKey },
            String(w.n8n_workflow_id || w.n8nId),
            RUNS_PER_WORKFLOW,
          )
          return runs.map((run) => fromRun(run, w.title))
        }),
      )
      for (const result of results) {
        if (result.status === 'rejected') unavailable += 1
        else for (const item of result.value) if (item) items.push(item)
      }
    }

    if (!approvalsDenied) {
      const cases = await query(
        `SELECT id, workflow_id, execution_id, status, decision, created_at, decided_at
           FROM dashboard.workflow_approval_cases
          WHERE user_id = $1
          ORDER BY created_at DESC
          LIMIT 100`,
        [user.user_id],
      )
      for (const row of cases.rows as ApprovalInput[]) {
        items.push(fromApproval(row, (id) => titles.get(id) ?? null))
      }
    }

    return NextResponse.json({ items: sortFeed(items), unavailable })
  } catch (err) {
    console.error('[GET /api/activity]', err)
    return NextResponse.json({ error: 'Failed to load activity' }, { status: 500 })
  }
}
