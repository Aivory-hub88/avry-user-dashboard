/**
 * Runs `fn` once the screen has had time to paint, not during mount. Background lookups that only
 * feed a notification card (failed schedules, expiring connections) used to go out in the same
 * burst as the ones the first screen needs; on a weak connection they queued ahead of them on the
 * same host. Returns a cancel function for the effect's cleanup.
 */
export function afterFirstPaint(fn: () => void, delayMs = 1800): () => void {
  if (typeof window === 'undefined') return () => {}
  let done = false
  const run = () => {
    if (done) return
    done = true
    fn()
  }
  const timer = window.setTimeout(() => {
    const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback
    if (ric) ric(run, { timeout: 2000 })
    else run()
  }, delayMs)
  return () => {
    done = true
    window.clearTimeout(timer)
  }
}
