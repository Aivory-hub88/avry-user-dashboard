import type { EnrichedTask } from "@/lib/airaTasks"

export type TaskTab = "running" | "attention" | "done"

/** The ledger has no "failed" state: a failure is a blocked task with a reason. So blocked and
 *  overdue work share one tab, and running holds only what is still on time. */
export function tabOf(t: Pick<EnrichedTask, "status" | "overdue">): TaskTab {
  if (t.status === "done") return "done"
  return t.status === "blocked" || t.overdue ? "attention" : "running"
}

export function splitTasks(tasks: EnrichedTask[]): Record<TaskTab, EnrichedTask[]> {
  const out: Record<TaskTab, EnrichedTask[]> = { running: [], attention: [], done: [] }
  for (const t of tasks) out[tabOf(t)].push(t)
  return out
}
