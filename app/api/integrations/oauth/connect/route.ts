/**
 * POST /api/integrations/oauth/connect
 *
 * Initiates a Composio OAuth connection for a given app, for the current user.
 * Returns a redirectUrl that the frontend opens in a popup.
 *
 * Request body:
 *   { appId: string, fromApp?: boolean, reconnect?: boolean }
 *   (fromApp: the iOS app, sign-in runs in Safari; reconnect: an account already exists)
 *
 * The acting user is resolved + gated server-side via resolveIntegrationUser()
 * (same as ?action=session/status on the sibling oauth route, and the
 * revoke path on that same route) — the client never supplies its own
 * userId, and an unauthenticated or unpaid caller never reaches Composio.
 *
 * Success response (200):
 *   { redirectUrl: string }
 *
 * Error response:
 *   { error: { code: string, message: string, details?: string } }
 */

import { NextRequest, NextResponse } from 'next/server'
import { getComposioClient, getComposioRedirectUrl, getOrCreateAuthConfigId } from '@/lib/composio'
import { resolveIntegrationUser } from '@/lib/integration-auth'

export async function POST(req: NextRequest): Promise<NextResponse> {
  const auth = await resolveIntegrationUser(req)
  if (!auth.ok) {
    return NextResponse.json(
      { error: { code: auth.code, message: auth.message } },
      { status: auth.status }
    )
  }
  const userId = auth.userId

  let body: { appId?: string; fromApp?: boolean; reconnect?: boolean }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: 'Invalid JSON body' } },
      { status: 400 }
    )
  }

  const { appId, fromApp, reconnect } = body

  if (!appId || typeof appId !== 'string') {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: 'appId is required' } },
      { status: 400 }
    )
  }

  try {
    const composio     = getComposioClient()
    const redirectUrl  = getComposioRedirectUrl()
    // v3 requires an auth config id; entity.initiateConnection({ appName })
    // no longer exists. link() (not initiate()) is the current method —
    // Composio retired initiate() for Composio-managed OAuth on 2026-07-03.
    const authConfigId = await getOrCreateAuthConfigId(composio, appId)

    // Composio v3 appends only `status` and `connected_account_id` to the
    // callback and keeps whatever is already on the URL, so carry the app with us.
    const callbackUrl = new URL(redirectUrl)
    callbackUrl.searchParams.set('appName', appId)
    if (fromApp === true) callbackUrl.searchParams.set('from', 'app')

    const connectionRequest = await composio.connectedAccounts.link(userId, authConfigId, {
      callbackUrl: callbackUrl.toString(),
      // Without this Composio refuses a second account while the old one is still active.
      ...(reconnect === true && { allowMultiple: true }),
    })

    console.log('[integrations/oauth/connect] initiated', {
      userId,
      appId,
      redirectUrl: connectionRequest.redirectUrl,
    })

    return NextResponse.json({
      redirectUrl: connectionRequest.redirectUrl ?? null,
      connectionId: connectionRequest.id ?? null,
    })
  } catch (err: unknown) {
    const details = err instanceof Error ? err.message : String(err)
    console.error('[integrations/oauth/connect] Composio error:', details)
    return NextResponse.json(
      {
        error: {
          code:    'COMPOSIO_ERROR',
          message: 'Failed to initiate OAuth connection',
          details,
        },
      },
      { status: 500 }
    )
  }
}
