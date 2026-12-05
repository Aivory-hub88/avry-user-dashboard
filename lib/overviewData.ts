import type { DashboardData } from '@/types/dashboard'
import { loadBlueprint, loadDiagnosticContext } from '@/lib/reportStorage'
import { authedFetch } from '@/lib/deployAuth'
import { asset } from '@/lib/asset'
import { formatWhen, type ActivityItem } from '@/lib/activity'
import { loadActivity } from '@/lib/activityClient'

async function loadWorkflows(): Promise<{ status?: string }[]> {
  const res = await authedFetch(asset('/api/workflows'))
  if (!res.ok) return []
  const list = await res.json()
  return Array.isArray(list) ? list : []
}

function describe(item: ActivityItem, locale: string): string {
  const name = item.workflowTitle ?? 'Workflow'
  const id = locale.startsWith('id')
  const states: Record<ActivityItem['status'], [string, string]> = {
    success: ['succeeded', 'berhasil'],
    failed: ['failed', 'gagal'],
    running: ['is running', 'sedang berjalan'],
    waiting: ['is waiting', 'menunggu'],
    canceled: ['was canceled', 'dibatalkan'],
    approved: ['was approved', 'disetujui'],
    rejected: ['was rejected', 'ditolak'],
  }
  return `${name} ${states[item.status][id ? 1 : 0]}`
}

/** Everything on the Overview comes from the account; a failed source shows as empty */
export async function loadOverviewData(locale: string): Promise<DashboardData> {
  const [context, blueprint, workflows, feed] = await Promise.all([
    loadDiagnosticContext().catch(() => null),
    loadBlueprint().catch(() => null),
    loadWorkflows().catch(() => []),
    loadActivity().catch(() => null),
  ])

  return {
    diagnostic: context
      ? {
          status: 'completed',
          score: context.scores?.composite === undefined ? undefined : Math.round(context.scores.composite),
          date: context.submittedAt ? formatWhen(context.submittedAt, locale) : undefined,
        }
      : { status: 'not_started' },
    blueprint: blueprint
      ? { status: blueprint.status === 'published' ? 'active' : 'draft', name: 'AI System Blueprint', version: blueprint.version }
      : { status: 'none' },
    workflows: {
      active: workflows.filter((w) => w.status === 'active').length,
      total: workflows.length,
    },
    recentActivity: (feed?.items ?? []).slice(0, 5).map((item) => ({
      id: item.id,
      type: 'execution',
      message: describe(item, locale),
      timestamp: formatWhen(item.at, locale),
    })),
  }
}
