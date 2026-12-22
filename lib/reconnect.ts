/**
 * Reconnecting adds a second Composio account next to the old one; the old one is removed only
 * once the new one is connected, so a sign-in that is abandoned loses nothing.
 */
type Row = { id: string; appId: string; status: string }

/** The connected account for `appId` that was not there when the sign-in started. */
export function findNewConnection<T extends Row>(conns: T[], appId: string, known?: ReadonlySet<string>): T | undefined {
  return conns.find((c) => c.appId === appId && c.status === 'connected' && !known?.has(c.id))
}
