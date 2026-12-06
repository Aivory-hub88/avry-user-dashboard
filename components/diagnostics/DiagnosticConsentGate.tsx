'use client'

/**
 * Asks for consent before the Deep Diagnostic reads anything, and records it
 * (append-only, per wording version) through /api/diagnostics/consent. The
 * chat underneath only mounts once the signed-in user has agreed to the
 * current wording, so nothing is typed, uploaded or sent before that.
 */

import { useEffect, useState, type ReactNode } from 'react'
import { asset } from '@/lib/asset'
import { authedFetch } from '@/lib/deployAuth'
import { useLocaleContext } from '@/hooks/useLocale'
import { CONSENT_COPY, CONSENT_VERSION, type ConsentLocale } from '@/lib/diagnosticConsent'
import styles from './DiagnosticConsentGate.module.css'

type State = 'loading' | 'needed' | 'granted' | 'load-error'

const ENDPOINT = '/api/diagnostics/consent'

export default function DiagnosticConsentGate({ children }: { children: ReactNode }) {
  const { locale, setLocale } = useLocaleContext()
  const L: ConsentLocale = locale === 'id' ? 'id' : 'en'
  const c = CONSENT_COPY[L]

  const [state, setState] = useState<State>('loading')
  const [agreed, setAgreed] = useState(false)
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
        <button type="button" className={styles.btn} onClick={() => { setState('loading'); setAttempt(n => n + 1) }}>{c.retry}</button>
      </div>
    )
  }

  return (
    <div className={styles.wrap}>
      <section className={styles.card} aria-labelledby="diag-consent-title">
        <div className={styles.top}>
          <button type="button" className={styles.lang} onClick={() => setLocale(L === 'id' ? 'en' : 'id')}>
            {L === 'id' ? 'EN' : 'ID'}
          </button>
        </div>
        <h1 id="diag-consent-title" className={styles.title}>{c.title}</h1>
        <p className={styles.lead}>{c.lead}</p>
        <ul className={styles.items}>
          {c.items.map(item => (
            <li key={item.heading}>
              <h2 className={styles.itemHead}>{item.heading}</h2>
              <p className={styles.itemBody}>{item.body}</p>
            </li>
          ))}
        </ul>
        <label className={styles.check}>
          <input type="checkbox" checked={agreed} onChange={e => setAgreed(e.target.checked)} />
          <span>{c.check}</span>
        </label>
        {saveError && <p className={styles.error} role="alert">{c.errorSave}</p>}
        <button type="button" className={styles.btn} disabled={!agreed || busy} onClick={() => void accept()}>
          {busy ? c.busy : c.accept}
        </button>
      </section>
    </div>
  )
}
