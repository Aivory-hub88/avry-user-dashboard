'use client'

/**
 * The question a visitor typed into the aivory.uk hero before signing up.
 * The landing page keeps it in sessionStorage (same origin, same tab); this
 * shows it back so it is not silently lost. Display only, never sent anywhere.
 */

import { useEffect, useState } from 'react'
import { useLocaleContext } from '@/hooks/useLocale'

/** Must match HERO_PROMPT_KEY in the landing repo (HeroPrompt.tsx). */
export const HERO_PROMPT_KEY = 'aivory:hero-prompt'

const COPY = {
  en: { label: 'You asked on our home page', copy: 'Copy', copied: 'Copied', dismiss: 'Dismiss' },
  id: { label: 'Pertanyaan Anda di halaman depan', copy: 'Salin', copied: 'Tersalin', dismiss: 'Tutup' },
}

export default function HeroPromptNote() {
  const { locale } = useLocaleContext()
  const c = COPY[locale === 'id' ? 'id' : 'en']
  const [prompt, setPrompt] = useState('')
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPrompt(sessionStorage.getItem(HERO_PROMPT_KEY)?.trim() ?? '')
    } catch {
      /* storage blocked: nothing to show */
    }
  }, [])

  if (!prompt) return null

  const dismiss = () => {
    try {
      sessionStorage.removeItem(HERO_PROMPT_KEY)
    } catch {
      /* storage blocked: hiding it is enough */
    }
    setPrompt('')
  }

  const copy = () => {
    navigator.clipboard?.writeText(prompt).then(() => setCopied(true), () => {})
  }

  const button = 'rounded-full border border-white/[0.14] px-3.5 py-1.5 text-[12px] font-medium text-white/80 transition hover:bg-white/[0.08]'

  return (
    <section aria-label={c.label} className="mb-5 flex flex-col gap-3 rounded-2xl border border-white/[0.1] bg-white/[0.04] px-5 py-4 md:flex-row md:items-center md:justify-between">
      <div className="min-w-0">
        <p className="text-[12px] text-white/55">{c.label}</p>
        <p className="mt-1 whitespace-pre-wrap break-words text-[14px] text-white/90">{prompt}</p>
      </div>
      <div className="flex shrink-0 gap-2">
        <button type="button" className={button} onClick={copy}>{copied ? c.copied : c.copy}</button>
        <button type="button" className={button} onClick={dismiss}>{c.dismiss}</button>
      </div>
    </section>
  )
}
