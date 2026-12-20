"use client"

import { useEffect, useMemo, useState } from "react"
import { collabAuthHeaders } from "@/lib/collabClient"
import { readCached, writeCached } from "@/lib/swrCache"

function createRequest<T>(url: string | null, publish: (data: T | null, error: boolean) => void, remember?: (data: T) => void) {
  let active = false
  let controller: AbortController | null = null
  let pending = false
  const refresh = async () => {
    if (!active || !url || document.hidden) return
    if (controller) {
      pending = true
      return
    }
    const current = new AbortController()
    controller = current
    try {
      const response = await fetch(url, {
        headers: collabAuthHeaders(), signal: current.signal, cache: "no-store",
      })
      if (!response.ok) throw new Error("Could not refresh discussion")
      const data = await response.json() as T
      if (active && !current.signal.aborted) {
        remember?.(data)
        publish(data, false)
      }
    } catch {
      if (active && !current.signal.aborted) publish(null, true)
    } finally {
      controller = null
      if (active && pending) {
        pending = false
        void refresh()
      }
    }
  }
  return {
    refresh,
    poll: () => { if (!controller) void refresh() },
    start: () => { active = true; void refresh() },
    stop: () => { active = false; pending = false; controller?.abort() },
  }
}

/**
 * `cache: true` (client-only screens, the iOS app): start from the last copy of this URL and reconcile
 * when the fetch lands, so an opened room does not start empty. Leave it off for anything the server renders.
 */
export function useDiscussionResource<T>(url: string | null, opts: { cache?: boolean } = {}) {
  const cache = !!opts.cache
  const [snapshot, setSnapshot] = useState<{
    identity: object
    data: T | null
    error: boolean
  } | null>(null)
  const request = useMemo(() => {
    const identity = {}
    return {
      identity,
      ...createRequest<T>(
        url,
        (data, error) => setSnapshot((previous) => ({
          identity,
          data: error && previous?.identity === identity ? previous.data : data,
          error,
        })),
        cache && url ? (data) => writeCached(`disc:${url}`, data) : undefined,
      ),
    }
  }, [url, cache])

  useEffect(() => {
    request.start()
    const timer = window.setInterval(request.poll, 5000)
    window.addEventListener("focus", request.poll)
    document.addEventListener("visibilitychange", request.poll)
    return () => {
      request.stop()
      window.clearInterval(timer)
      window.removeEventListener("focus", request.poll)
      document.removeEventListener("visibilitychange", request.poll)
    }
  }, [request])

  const current = snapshot?.identity === request.identity ? snapshot : null
  const cached = cache && url && !current ? readCached<T>(`disc:${url}`) : null
  return {
    data: current?.data ?? cached,
    loading: !!url && !current && !cached,
    error: current?.error ?? false,
    refresh: request.refresh,
  }
}
