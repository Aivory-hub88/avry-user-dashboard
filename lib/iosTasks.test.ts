import { describe, expect, it } from "vitest"
import { splitTasks } from "./iosTasks"
import type { EnrichedTask } from "./airaTasks"

const task = (task_id: string, status: string, overdue = false) => ({ task_id, status, overdue }) as EnrichedTask

describe("splitTasks", () => {
  it("puts blocked and overdue work under attention, and keeps done work out of it", () => {
    const tabs = splitTasks([task("a", "todo"), task("b", "in_progress"), task("c", "in_progress", true), task("d", "blocked"), task("e", "done")])
    expect(tabs.running.map((t) => t.task_id)).toEqual(["a", "b"])
    expect(tabs.attention.map((t) => t.task_id)).toEqual(["c", "d"])
    expect(tabs.done.map((t) => t.task_id)).toEqual(["e"])
  })
})
