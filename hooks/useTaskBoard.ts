"use client"

import { useCallback, useEffect, useState } from "react"
import { authedFetch } from "@/lib/deployAuth"
import type { EnrichedTask } from "@/lib/airaTasks"

const POLL_MS = 15_000

/** Every agent's tasks, refreshed while `active`. `tasks` is null until the first good load. */
export function useTaskBoard(active: boolean) {
  const [tasks, setTasks] = useState<EnrichedTask[] | null>(null)
  const [failed, setFailed] = useState(false)

  const reload = useCallback(async () => {
    try {
      const r = await authedFetch("/api/aira/tasks?limit=200")
      if (!r.ok) throw new Error(String(r.status))
      const j = (await r.json()) as { tasks?: EnrichedTask[] }
      setTasks(j.tasks ?? [])
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [])

  useEffect(() => {
    if (!active) return
    // reload only sets state after its await.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload()
    const id = setInterval(reload, POLL_MS)
    return () => clearInterval(id)
  }, [active, reload])

  return { tasks, failed, reload }
}
