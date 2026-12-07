/**
 * True only under `next dev` opened on a loopback host. Used to skip the
 * sign-in requirement while developing. Production builds always get false.
 */
export function isLocalDev(): boolean {
  if (process.env.NODE_ENV !== 'development' || typeof window === 'undefined') return false
  const host = window.location.hostname
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]'
}
