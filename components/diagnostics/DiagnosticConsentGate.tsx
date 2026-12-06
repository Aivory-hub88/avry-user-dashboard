'use client'

/**
 * Asks for consent before the Deep Diagnostic reads anything, and records it
 * (append-only, per wording version) through /api/diagnostics/consent. The
 * chat underneath only mounts once the signed-in user has agreed to the
 * current wording, so nothing is typed, uploaded or sent before that.
 */

import { useEffect, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { ChevronDown, Clock, FileText, Send, ShieldCheck, type LucideIcon } from 'lucide-react'
import { asset } from '@/lib/asset'
import { authedFetch } from '@/lib/deployAuth'
import { useLocaleContext } from '@/hooks/useLocale'
import { CONSENT_COPY, CONSENT_VERSION, type ConsentIcon, type ConsentLocale } from '@/lib/diagnosticConsent'
import styles from './DiagnosticConsentGate.module.css'

type State = 'loading' | 'needed' | 'granted' | 'load-error'

const ICONS: Record<ConsentIcon, LucideIcon> = { read: FileText, send: Send, keep: Clock }

const ENDPOINT = '/api/diagnostics/consent'

export default function DiagnosticConsentGate({ children }: { children: ReactNode }) {
  const { locale, setLocale } = useLocaleContext()
  const L: ConsentLocale = locale === 'id' ? 'id' : 'en'
  const c = CONSENT_COPY[L]
  const router = useRouter()

  const [state, setState] = useState<State>('loading')
  const [busy, setBusy] = useState(false)
  const [saveError, setSaveError] = useState(false)

  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    authedFetch(asset(ENDPOINT))
      .then(res => {
        if (!res.ok) throw new Error(String(res.status))
        return res.json()
      })
      .then(data => {
        if (cancelled) return
        const ok = data?.consent?.granted === true && data.consent.version === CONSENT_VERSION
        setState(ok ? 'granted' : 'needed')
      })
      .catch(() => { if (!cancelled) setState('load-error') })
    return () => { cancelled = true }
  }, [attempt])

  const accept = async () => {
    setBusy(true)
    setSaveError(false)
    try {
      const res = await authedFetch(asset(ENDPOINT), {
        method: 'POST',
        body: JSON.stringify({ version: CONSENT_VERSION, locale: L }),
      })
      if (!res.ok) throw new Error(String(res.status))
      setState('granted')
    } catch {
      setSaveError(true)
    } finally {
      setBusy(false)
    }
  }

  if (state === 'granted') return <>{children}</>

  if (state === 'loading') {
    return (
      <div className={styles.center} role="status" aria-label={c.loading}>
        <div className={styles.spinner} />
      </div>
    )
  }

  if (state === 'load-error') {
    return (
      <div className={styles.center}>
        <p className={styles.error}>{c.errorLoad}</p>
        <button type="button" className={styles.primary} style={{ width: 'auto' }} onClick={() => { setState('loading'); setAttempt(n => n + 1) }}>{c.retry}</button>
      </div>
    )
  }

  return (
    <div className={styles.wrap}>
      <section className={styles.sheet} aria-labelledby="diag-consent-title">
        <button type="button" className={styles.lang} onClick={() => setLocale(L === 'id' ? 'en' : 'id')}>
          {L === 'id' ? 'EN' : 'ID'}
        </button>

        <div className={styles.tile} aria-hidden="true">
          <ShieldCheck size={30} strokeWidth={1.6} />
        </div>
        <h1 id="diag-consent-title" className={styles.title}>{c.title}</h1>
        <p className={styles.lead}>{c.lead}</p>

        <ul className={styles.points}>
          {c.highlights.map(h => {
            const Icon = ICONS[h.icon]
            return (
              <li key={h.heading} className={styles.point}>
                <span className={styles.pointIcon} aria-hidden="true"><Icon size={19} strokeWidth={1.7} /></span>
                <div>
                  <h2 className={styles.pointHead}>{h.heading}</h2>
                  <p className={styles.pointBody}>{h.body}</p>
                </div>
              </li>
            )
          })}
        </ul>

        <details className={styles.more}>
          <summary>
            {c.detailsLabel}
            <ChevronDown className={styles.chev} size={18} strokeWidth={1.8} aria-hidden="true" />
          </summary>
          <div className={styles.details}>
            {c.items.map(item => (
              <div key={item.heading}>
                <h3 className={styles.detailHead}>{item.heading}</h3>
                <p className={styles.detailBody}>{item.body}</p>
              </div>
            ))}
          </div>
        </details>

        {saveError && <p className={styles.error} role="alert">{c.errorSave}</p>}
        <div className={styles.actions}>
          <button type="button" className={styles.primary} disabled={busy} onClick={() => void accept()}>
            {busy ? c.busy : c.accept}
          </button>
          <button type="button" className={styles.secondary} disabled={busy} onClick={() => router.push('/diagnostics')}>
            {c.decline}
          </button>
        </div>
        <p className={styles.legal}>{c.legal}</p>
      </section>
    </div>
  )
}
