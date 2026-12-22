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
