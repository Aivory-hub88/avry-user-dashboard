"use client"
// Whether the collapsed agent column folds its avatar list into a short stack.
// Same pattern as useAgentColumnCollapse, own storage key.
import { useState, useEffect, useCallback } from "react"

const STORAGE_KEY = "aivory_agent_stack_folded"

export function useAgentStackFold() {
  const [folded, setFolded] = useState(false)

  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (localStorage.getItem(STORAGE_KEY) === "true") setFolded(true)
    } catch {
      // localStorage unavailable
    }
  }, [])

  const toggle = useCallback(() => {
    setFolded((prev) => {
      try {
        localStorage.setItem(STORAGE_KEY, String(!prev))
      } catch {
        // localStorage unavailable
      }
      return !prev
    })
  }, [])

  return { folded, toggle }
}
