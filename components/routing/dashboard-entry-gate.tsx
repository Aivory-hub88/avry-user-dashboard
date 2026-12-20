'use client'

/**
 * DashboardEntryGate — operational-dashboard access gate (nextjs-console)
 *
 * Wraps the dashboard route group and renders its children only once the
 * {@link useDashboardAccess} state machine resolves to `allowed`. The hook
 * owns the access decision; the gate owns the single navigation on denial
 * (hook runs with `navigate: false`):
 *
 *   - `loading` → full-screen loading state while access resolves after
 *      hydration (Req 3.6 monotonic transition; design `resolveDashboardAccess`).
 *   - `denied` + sign-in → session-expired notice (explains + counts down,
 *      then navigates once). Any other denial → render `null`, exposing NO
 *      dashboard content or user data to a user being routed away
 *      (Req 13.4, 13.5, 13.6).
 *   - `allowed` → render the protected `children`.
 *
 * Because nothing but a neutral spinner is rendered until the status is
 * explicitly `allowed`, an unauthenticated or free-tier visitor never sees any
 * Product_Dashboard markup or user data — denial is fail-closed by construction.
 *
 * Requirements: 3.6, 13.4, 13.5, 13.6
 */

import type { ReactNode } from 'react'
import LoadingState from '@/components/dashboard/LoadingState'
import SessionExpiredNotice from '@/components/SessionExpiredNotice'
import { useDashboardAccess } from '@/hooks/useDashboardAccess'

export interface DashboardEntryGateProps {
  /** Protected dashboard content, rendered only when access resolves to `allowed`. */
  children: ReactNode
}

/**
 * Client gate for the dashboard route group. Shows a loading state until access
 * resolves, renders `children` only when access is `allowed`.
 *
 * On denial the gate owns the single navigation (the hook runs with
 * `navigate: false`): a sign-in denial renders the session-expired notice —
 * which explains WHY ("sesi telah berakhir", 8s countdown) instead of
 * redirecting in silence — while any other denial renders `null` exactly as
 * before, so no dashboard content or user data is exposed while navigating
 * away (Req 13.4, 13.5, 13.6).
 */
export function DashboardEntryGate({ children }: DashboardEntryGateProps) {
  const { status, redirect } = useDashboardAccess({ navigate: false })

  // Access granted — reveal the protected dashboard content.
  if (status === 'allowed') {
    return <>{children}</>
  }

  // Denied.
  if (status === 'denied') {
    if (redirect === 'sign-in') {
      return <SessionExpiredNotice autoNavigate />
    }
    return null
  }

  // `loading` (SSR + pre-resolution): neutral full-screen loading state, no
  // dashboard content or user data (Req 3.6).
  // Marked so the iOS app hides it: access is decided from the local session in one tick, and the
  // app shows its own background instead of a 'Loading your dashboard...' flash on every launch.
  return (
    <div data-entry-loading>
      <LoadingState />
    </div>
  )
}

export default DashboardEntryGate
