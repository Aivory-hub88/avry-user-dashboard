/**
 * Opens a provider's sign-in page. False means it did not open.
 *
 * The iOS app hands the page to Safari and still returns null from window.open, so there null is
 * the normal answer: the caller carries on and polls for the connection. Builds that do this say
 * so with `opensWindows`; in an older one nothing opens and null really is a failure.
 */
export function openOAuthWindow(url: string): boolean {
  const popup = window.open(url, 'composio-oauth', 'width=600,height=700')
  if (popup) return true
  return (window as unknown as { __AIVORY_APP__?: { opensWindows?: boolean } }).__AIVORY_APP__?.opensWindows === true
}

/**
 * Body for the connect request. Inside the iOS app the sign-in runs in Safari, which does not
 * share the app's login, so the server must end it on a "return to the app" page instead.
 */
export function oauthConnectBody(appId: string, reconnect = false): string {
  const inApp = (window as unknown as { __AIVORY_APP__?: { opensWindows?: boolean } }).__AIVORY_APP__?.opensWindows === true
  return JSON.stringify({ appId, ...(inApp && { fromApp: true }), ...(reconnect && { reconnect: true }) })
}
