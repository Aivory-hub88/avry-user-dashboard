import { authedFetch } from '@/lib/deployAuth'
import { asset } from '@/lib/asset'
import type { ActivityFeed } from '@/lib/activity'

/** Throws with the HTTP status so a failure is never shown as "no activity" */
export async function loadActivity(): Promise<ActivityFeed> {
  const res = await authedFetch(asset('/api/activity'))
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return (await res.json()) as ActivityFeed
}
