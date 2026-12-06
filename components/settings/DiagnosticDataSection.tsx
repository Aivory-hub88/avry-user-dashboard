'use client'

import { useCallback, useEffect, useState } from 'react'
import { asset } from '@/lib/asset'
import { authedFetch } from '@/lib/deployAuth'
import { clearDiagnosticLocalData } from '@/lib/diagnosticLocalData'
import { DeepDiagnosticService } from '@/services/deepDiagnostic'

type Consent = { version: string; granted: boolean; created_at: string } | null
type Confirming = null | 'withdraw' | 'delete'
type Notice = { kind: 'error' | 'ok'; text: string }

const ENDPOINT = '/api/diagnostics/consent'

function day(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })
}

function statusLine(consent: Consent, currentVersion: string | null): string {
  if (!consent) return 'You have not agreed to the Deep Diagnostic yet.'
  const when = day(consent.created_at)
  if (!consent.granted) return `You withdrew your consent on ${when}. The Deep Diagnostic will ask again before it reads anything.`
  if (currentVersion && consent.version !== currentVersion) return `You agreed on ${when}, to an earlier version of the wording. It will ask you again.`
  return `You agreed on ${when}.`
}

/** Withdraw consent for the Deep Diagnostic, or delete what it saved. Lives in Settings > Account. */
export function DiagnosticDataSection() {
  const [loading, setLoading] = useState(true)
  const [consent, setConsent] = useState<Consent>(null)
  const [currentVersion, setCurrentVersion] = useState<string | null>(null)
  const [confirming, setConfirming] = useState<Confirming>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await authedFetch(asset(ENDPOINT))
      if (!res.ok) throw new Error(String(res.status))
      const data = await res.json()
      setConsent(data.consent ?? null)
      setCurrentVersion(data.current_version ?? null)
    } catch {
      setNotice({ kind: 'error', text: 'Could not load your consent status.' })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load])

  const run = async (deleteData: boolean) => {
    setBusy(true)
    setNotice(null)
    try {
      const res = await authedFetch(asset(`${ENDPOINT}/withdraw`), { method: 'POST', body: JSON.stringify({ deleteData }) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok && !data.withdrawn) throw new Error('failed')
      if (deleteData && data.deleted) {
        DeepDiagnosticService.clearProgress()
        clearDiagnosticLocalData()
      }
      setConfirming(null)
      await load()
      if (deleteData && !data.deleted) {
        setNotice({ kind: 'error', text: 'Your consent is withdrawn, but your saved data could not be deleted. Try again.' })
      } else {
        setNotice({ kind: 'ok', text: deleteData ? 'Your diagnostic data is deleted and your consent is withdrawn.' : 'Your consent is withdrawn.' })
      }
    } catch {
      setNotice({ kind: 'error', text: 'Something went wrong and nothing was changed. Try again.' })
    } finally {
      setBusy(false)
    }
  }

  const button = 'px-4 py-2 text-[13px] font-medium border border-white/10 rounded-md hover:bg-white/5 transition-colors disabled:opacity-40'
  const danger = `${button} text-red-400 hover:text-red-300`

  return (
    <div className="mb-10">
      <h3 className="text-base font-semibold mb-1">Deep Diagnostic data</h3>
      <p className="text-[13px] text-white/60 mb-4">
        {loading ? 'Loading…' : statusLine(consent, currentVersion)}
      </p>

      {notice && (
        <p className={`text-[13px] mb-3 ${notice.kind === 'error' ? 'text-red-400' : 'text-emerald-400'}`} role={notice.kind === 'error' ? 'alert' : 'status'}>
          {notice.text}
        </p>
      )}

      {confirming === null && (
        <div className="flex flex-wrap gap-3">
          {consent?.granted === true && (
            <button className={button} disabled={busy || loading} onClick={() => setConfirming('withdraw')}>Withdraw consent</button>
          )}
          <button className={danger} disabled={busy || loading} onClick={() => setConfirming('delete')}>Delete my diagnostic data</button>
        </div>
      )}

      {confirming === 'withdraw' && (
        <div>
          <p className="text-[13px] text-white/70 mb-3">
            The Deep Diagnostic will stop reading anything new and will ask for your consent again. Your saved report, blueprint and roadmap stay until you delete them.
          </p>
          <div className="flex gap-3">
            <button className={button} disabled={busy} onClick={() => void run(false)}>{busy ? 'Working…' : 'Withdraw consent'}</button>
            <button className={button} disabled={busy} onClick={() => setConfirming(null)}>Cancel</button>
          </div>
        </div>
      )}

      {confirming === 'delete' && (
        <div>
          <p className="text-[13px] text-white/70 mb-3">
            This deletes your saved report, blueprint, roadmap and assessment history from your account and from this browser, and withdraws your consent. It cannot be undone.
          </p>
          <div className="flex gap-3">
            <button className={danger} disabled={busy} onClick={() => void run(true)}>{busy ? 'Deleting…' : 'Delete everything'}</button>
            <button className={button} disabled={busy} onClick={() => setConfirming(null)}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  )
}
