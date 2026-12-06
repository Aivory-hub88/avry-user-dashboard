import { ORIGIN_LABEL, summarizeOrigins, type FigureOriginItem } from '@/lib/figureOrigins'
import styles from './FigureOrigins.module.css'

const COPY = {
  en: {
    title: 'Where the numbers come from',
    summary: (own: number, model: number) =>
      `${own} of the inputs behind this report are yours; ${model} are assumptions Aivory filled in. Treat the figures that depend on those assumptions as estimates.`,
  },
  id: {
    title: 'Dari mana angka-angka ini berasal',
    summary: (own: number, model: number) =>
      `${own} masukan di balik laporan ini berasal dari Anda; ${model} adalah asumsi yang Aivory isi. Anggap angka yang bergantung pada asumsi itu sebagai estimasi.`,
  },
} as const

export default function FigureOrigins({
  items,
  locale,
  profileSource,
}: {
  items: FigureOriginItem[] | undefined
  locale: 'en' | 'id'
  /** Set when the AI read a website or document for this report. */
  profileSource?: 'website' | 'document' | null
}) {
  if (!items || items.length === 0) return null
  const all: FigureOriginItem[] = profileSource
    ? [
        ...items,
        {
          id: 'profile',
          origin: profileSource,
          en: 'Company profile and observations',
          id_: 'Profil perusahaan dan pengamatan',
          noteEn: 'Read from what you provided. It does not change your score.',
          noteId: 'Dibaca dari yang Anda berikan. Tidak mengubah skor Anda.',
        },
      ]
    : items
  const { own, model, total } = summarizeOrigins(all)
  const c = COPY[locale]
  return (
    <section className={styles.box} aria-label={c.title}>
      <h3 className={styles.title}>{c.title}</h3>
      <p className={styles.summary}>{c.summary(own, model)}</p>
      <div className={styles.bar} aria-hidden="true">
        <span className={styles.barOwn} style={{ width: `${(own / total) * 100}%` }} />
        <span className={styles.barModel} style={{ width: `${(model / total) * 100}%` }} />
      </div>
      <ul className={styles.list}>
        {all.map(item => (
          <li key={item.id} className={styles.row}>
            <span className={`${styles.chip} ${item.origin === 'model' ? styles.chipModel : ''}`}>
              {ORIGIN_LABEL[item.origin][locale]}
            </span>
            <span className={styles.what}>
              {locale === 'id' ? item.id_ : item.en}
              {(locale === 'id' ? item.noteId : item.noteEn) && (
                <span className={styles.note}>{locale === 'id' ? item.noteId : item.noteEn}</span>
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}
