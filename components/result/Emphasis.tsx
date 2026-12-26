import type { ReactNode } from 'react'
import styles from './Emphasis.module.css'

/**
 * Report prose with a visual hierarchy: figures, scores, quoted terms, dimensions and maturity levels read heavier
 * and brighter, the connecting words lighter, so the eye lands on what the sentence is about.
 */
const KEY_TERMS = [
  'Nascent', 'Initiating', 'Developing', 'Defined', 'Optimising', 'Optimizing',
  'Strategy', 'Data', 'Process', 'People', 'Governance', 'Security',
  'Strategi', 'Proses', 'Orang', 'Tata Kelola', 'Keamanan',
]

const PATTERN = new RegExp(
  [
    '(?:Rp|IDR|USD|US\\$|\\$)\\s?\\d[\\d.,]*(?:\\s?(?:juta|miliar|million|billion|[kKmMbB]))?', // money
    '\\d[\\d.,]*\\s?(?:/\\s?\\d+|%|x|×|months?|bulan|hours?|jam|days?|hari|years?|tahun)', // figures with a unit
    '\\(\\d+\\)', // (30) scores
    '"[^"]{2,60}"|“[^”]{2,60}”', // quoted terms
    `\\b(?:${KEY_TERMS.join('|')})\\b(?=\\s*\\(\\d)`, // dimension followed by its score
    'already covers this plan|sudah menutup biaya plan ini|about \\d+x what this plan costs|sekitar \\d+x lipat dari biaya plan ini', // selling points
    '\\b(?:Operational|Business|Enterprise|Starter|Growth|Pro)(?: plan| seats?)?\\b(?=[ ,.:]|$)', // plan names
    `\\b(?:${KEY_TERMS.slice(0, 6).join('|')})\\b(?=\\s+(?:band|level|tahap|tingkat))`,
  ].join('|'),
  'g',
)

export function emphasise(raw: string): ReactNode[] {
  // Stored reports and written analysis can still carry long dashes; Aivory copy does not use them.
  const text = raw.replace(/\s+—\s+/g, ', ')
  const out: ReactNode[] = []
  let last = 0
  for (const m of text.matchAll(PATTERN)) {
    const at = m.index ?? 0
    if (at > last) out.push(text.slice(last, at))
    out.push(<strong key={at} className={styles.key}>{m[0]}</strong>)
    last = at + m[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

export function Emphasis({ text }: { text: string }) {
  return <>{emphasise(text)}</>
}
