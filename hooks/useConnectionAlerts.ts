'use client'
/**
 * Standing problems with an agent's connected tools, for the office rail:
 * a connection whose credential was rejected (verification_failed) or whose
 * Odoo API key expires within a week. The backend checks Odoo keys every
 * 6 h (check_shared_odoo_keys); without surfacing it here the only warning
 * lived inside Customise agent, where nobody looks until the agent fails.
 *
 * Errors are swallowed on purpose, same as useScheduleAlerts: a missing
 * alert must never break the rail. `failed` is there for the Inbox, which
 * would otherwise say "All clear" when the check did not run.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { afterFirstPaint } from '@/lib/afterFirstPaint'
import { credentialDaysLeft, listAllTenantMcpServers, type TenantMcpServer } from '@/lib/tenantMcpServers'

const POLL_MS = 10 * 60_000

export interface ConnectionAlert {
  id: string
  agentType: string
  serverName: string
  /** 'failed' = reconnect needed now; 'expiring' = key ends within 7 days. */
  state: 'failed' | 'expiring'
  daysLeft: number | null
  detail: string | null
}

export function connectionAlertsFrom(servers: TenantMcpServer[], now = Date.now()): ConnectionAlert[] {
  const out: ConnectionAlert[] = []
  for (const s of servers) {
    if (s.status === 'verification_failed') {
      out.push({ id: `conn:${s.id}`, agentType: s.agent_type, serverName: s.name, state: 'failed', daysLeft: null, detail: s.last_verify_error })
    } else if (s.status === 'verified') {
      const days = credentialDaysLeft(s, 7, now)
      if (days !== null) {
        out.push({ id: `conn:${s.id}`, agentType: s.agent_type, serverName: s.name, state: 'expiring', daysLeft: days, detail: null })
      }
    }
  }
  return out
}

export function useConnectionAlerts(): { alertsByAgent: Record<string, ConnectionAlert[]>; failed: boolean; loaded: boolean; refetch: () => void } {
  const [alerts, setAlerts] = useState<ConnectionAlert[]>([])
  const [failed, setFailed] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const cancelled = useRef(false)

  const refetch = useCallback(() => {
    listAllTenantMcpServers()
      .then((servers) => {
        if (cancelled.current) return
        setAlerts(connectionAlertsFrom(servers))
        setFailed(false)
      })
      .catch(() => {
        if (!cancelled.current) setFailed(true)
      })
      .finally(() => {
        if (!cancelled.current) setLoaded(true)
      })
  }, [])

  useEffect(() => {
    cancelled.current = false
    let t: ReturnType<typeof setInterval> | undefined
    const cancelDefer = afterFirstPaint(() => {
      refetch()
      t = setInterval(refetch, POLL_MS)
    })
    return () => {
      cancelled.current = true
      cancelDefer()
      if (t) clearInterval(t)
    }
  }, [refetch])

  const alertsByAgent = useMemo(
    () =>
      alerts.reduce<Record<string, ConnectionAlert[]>>((acc, a) => {
        ;(acc[a.agentType] ??= []).push(a)
        return acc
      }, {}),
    [alerts],
  )
  return { alertsByAgent, failed, loaded, refetch }
}
