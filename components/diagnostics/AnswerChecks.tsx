import { contradictionText, type Contradiction } from '@/lib/diagnosticContradictions'
import styles from './AnswerChecks.module.css'

const COPY = {
  en: {
    review: { title: 'Some answers do not line up', lead: 'These pairs of answers disagree. Fix a slip now, or submit as is: the report will mark these as claims to verify.' },
    report: { title: 'Answers worth double-checking', lead: 'Your score is built from your own answers, and these pairs disagree. Treat the related scores as unverified until you confirm them.' },
    conflict: 'Conflict',
    check: 'Check',
    edit: 'Edit my answers',
  },
  id: {
    review: { title: 'Ada jawaban yang tidak saling cocok', lead: 'Pasangan jawaban ini saling bertentangan. Perbaiki bila salah isi, atau kirim apa adanya: laporan akan menandainya sebagai klaim yang perlu diverifikasi.' },
    report: { title: 'Jawaban yang perlu dicek ulang', lead: 'Skor Anda dibangun dari jawaban Anda sendiri, dan pasangan jawaban ini saling bertentangan. Anggap skor terkait belum terverifikasi sampai Anda memastikannya.' },
    conflict: 'Bertentangan',
    check: 'Cek',
    edit: 'Ubah jawaban saya',
  },
} as const

export default function AnswerChecks({
  items,
  locale,
  variant,
  onEdit,
}: {
  items: Contradiction[] | undefined
  locale: 'en' | 'id'
  variant: 'review' | 'report'
  onEdit?: () => void
}) {
  if (!items || items.length === 0) return null
  const c = COPY[locale]
  return (
    <section className={styles.box} aria-label={c[variant].title}>
      <h3 className={styles.title}>{c[variant].title}</h3>
      <p className={styles.lead}>{c[variant].lead}</p>
      <ul className={styles.list}>
        {items.map(item => (
          <li key={item.id} className={styles.item}>
            <span className={`${styles.tag} ${item.kind === 'conflict' ? styles.tagConflict : ''}`}>
              {item.kind === 'conflict' ? c.conflict : c.check}
            </span>
            <span>{contradictionText(item, locale)}</span>
          </li>
        ))}
      </ul>
      {onEdit && (
        <button type="button" className={styles.action} onClick={onEdit}>{c.edit}</button>
      )}
    </section>
  )
}
