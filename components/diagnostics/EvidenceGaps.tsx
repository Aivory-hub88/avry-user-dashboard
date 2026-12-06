import Link from 'next/link'
import type { EvidenceGap } from '@/lib/evidenceGaps'
import styles from './EvidenceGaps.module.css'

const COPY = {
  en: {
    title: 'Evidence still missing',
    summary: (n: number, high: number) =>
      `${n} ${n === 1 ? 'thing is' : 'things are'} not yet backed by evidence${high > 0 ? `, ${high} of them behind the savings figures` : ''}. Providing them would firm up the report. None of this changes your score.`,
    ask: 'To back it:',
    add: 'Add it',
  },
  id: {
    title: 'Bukti yang masih kurang',
    summary: (n: number, high: number) =>
      `${n} hal belum didukung bukti${high > 0 ? `, ${high} di antaranya di balik angka penghematan` : ''}. Melengkapinya akan memperkuat laporan. Ini tidak mengubah skor Anda.`,
    ask: 'Untuk mendukungnya:',
    add: 'Tambahkan',
  },
} as const

export default function EvidenceGaps({ items, locale }: { items: EvidenceGap[] | undefined; locale: 'en' | 'id' }) {
  if (!items || items.length === 0) return null
  const c = COPY[locale]
  const high = items.filter(g => g.priority === 'high').length
  return (
    <section className={styles.box} aria-label={c.title}>
      <h3 className={styles.title}>{c.title}</h3>
      <p className={styles.summary}>{c.summary(items.length, high)}</p>
      <ul className={styles.list}>
        {items.map(g => (
          <li key={g.id} className={`${styles.item} ${g.priority === 'high' ? styles.itemHigh : ''}`}>
            <span className={styles.text}>
              <span className={styles.claim}>{locale === 'id' ? g.id_ : g.en}</span>
              <span className={styles.ask}><span className={styles.askLabel}>{c.ask}</span>{locale === 'id' ? g.askId : g.askEn}</span>
            </span>
            {g.step && (
              <Link href={`/diagnostics/deep?step=${encodeURIComponent(g.step)}`} className={styles.add}>{c.add}</Link>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
