'use client'

import { useCallback, useState, useSyncExternalStore } from 'react'
import GlassSwitch from '@/components/shared/GlassSwitch'
import { PUSH_KINDS, disablePush, enablePush, pushEnabled, pushSupported, setPushKinds, storedKinds, type PushKind } from '@/lib/iosPush'

const KIND_LABELS: Record<PushKind, string> = {
  approvals: 'Approvals waiting',
  runs: 'Failed missions',
  mentions: 'Mentions in rooms',
}

const noSubscribe = () => () => {}

/**
 * Notification switches for the Mac app: the master one registers this Mac with APNs, the rest choose
 * what is sent. On the website there is no native bridge, so it only says where notifications live.
 */
export function NotificationsSection() {
  const supported = useSyncExternalStore(noSubscribe, pushSupported, () => false)
  const [enabled, setEnabled] = useState(() => pushEnabled())
  const [kinds, setKinds] = useState<PushKind[]>(() => storedKinds())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const run = useCallback(async (work: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await work()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Try again.')
    } finally {
      setBusy(false)
    }
  }, [])

  if (!supported) {
    return <p className="text-white/50 text-sm">Notifications are available in the Aivory app for Mac and iPhone.</p>
  }

  const toggleMaster = (next: boolean) =>
    run(async () => {
      if (next) await enablePush(kinds)
      else await disablePush()
      setEnabled(next)
    })

  const toggleKind = (kind: PushKind, next: boolean) =>
    run(async () => {
      const updated = PUSH_KINDS.filter((k) => (k === kind ? next : kinds.includes(k)))
      await setPushKinds(updated)
      setKinds(updated)
    })

  return (
    <div>
      <div className="flex items-center justify-between py-4 border-b border-white/5">
        <div>
          <div className="text-sm font-medium text-white">Notifications on this Mac</div>
          <div className="text-sm text-white/50 mt-0.5">Get an alert even when Aivory is closed.</div>
        </div>
        <GlassSwitch checked={enabled} disabled={busy} onChange={toggleMaster} aria-label="Notifications on this Mac" />
      </div>
      {enabled &&
        PUSH_KINDS.map((k) => (
          <div key={k} className="flex items-center justify-between py-4 border-b border-white/5">
            <span className="text-sm text-white">{KIND_LABELS[k]}</span>
            <GlassSwitch checked={kinds.includes(k)} disabled={busy} onChange={(next) => toggleKind(k, next)} aria-label={KIND_LABELS[k]} />
          </div>
        ))}
      {error && <p className="m-0 mt-3 text-sm text-[#eea079]">{error}</p>}
    </div>
  )
}
