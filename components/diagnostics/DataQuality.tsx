import { qualityFlagText, type SpreadsheetQuality } from '@/lib/spreadsheetQuality'
import styles from './DataQuality.module.css'

const COPY = {
  en: {
    title: 'Quality of the spreadsheet you attached',
    summary: (rows: number, cols: number) =>
      `We measured ${rows.toLocaleString('en-US')} rows across ${cols} columns. Only these measurements are kept, not the rows themselves. They do not change your score.`,
    complete: 'Cells filled',
    dupes: 'Repeated rows',
    sparse: 'Mostly empty columns',
    fresh: 'Newest date',
    freshDays: (d: number) => (d === 0 ? 'today' : `${d} days ago`),
    none: 'none found',
    clean: 'No structural problems found in this sheet.',
    truncated: 'The sheet was longer than 50,000 rows, so only the first 50,000 were measured.',
  },
  id: {
    title: 'Kualitas spreadsheet yang Anda lampirkan',
    summary: (rows: number, cols: number) =>
      `Kami mengukur ${rows.toLocaleString('id-ID')} baris di ${cols} kolom. Hanya hasil ukur ini yang disimpan, bukan baris-barisnya. Ini tidak mengubah skor Anda.`,
    complete: 'Sel terisi',
    dupes: 'Baris kembar',
    sparse: 'Kolom hampir kosong',
    fresh: 'Tanggal terbaru',
    freshDays: (d: number) => (d === 0 ? 'hari ini' : `${d} hari lalu`),
    none: 'tidak ada',
    clean: 'Tidak ada masalah struktur yang ditemukan di sheet ini.',
    truncated: 'Sheet lebih panjang dari 50.000 baris, jadi hanya 50.000 baris pertama yang diukur.',
  },
} as const

const pct = (n: number) => `${Math.round(n * 100)}%`

export default function DataQuality({ quality, locale }: { quality: SpreadsheetQuality | undefined; locale: 'en' | 'id' }) {
  if (!quality || quality.rows === 0) return null
  const c = COPY[locale]
  return (
    <section className={styles.box} aria-label={c.title}>
      <h3 className={styles.title}>{c.title}</h3>
      <p className={styles.summary}>{c.summary(quality.rows, quality.columns)}</p>
      <dl className={styles.stats}>
        <div className={styles.stat}><dd className={styles.statValue}>{pct(quality.completeness)}</dd><dt className={styles.statLabel}>{c.complete}</dt></div>
        <div className={styles.stat}><dd className={styles.statValue}>{pct(quality.duplicateRows)}</dd><dt className={styles.statLabel}>{c.dupes}</dt></div>
        <div className={styles.stat}><dd className={styles.statValue}>{quality.sparseColumns}</dd><dt className={styles.statLabel}>{c.sparse}</dt></div>
        <div className={styles.stat}>
          <dd className={styles.statValue}>{quality.latestDateAgeDays === null ? c.none : c.freshDays(quality.latestDateAgeDays)}</dd>
          <dt className={styles.statLabel}>{c.fresh}</dt>
        </div>
      </dl>
      {quality.flags.length === 0 ? (
        <p className={styles.ok}>{c.clean}</p>
      ) : (
        <ul className={styles.flags}>
          {quality.flags.map(f => (
            <li key={f} className={styles.flag}><span className={styles.dot} aria-hidden="true" />{qualityFlagText(f, locale)}</li>
          ))}
        </ul>
      )}
      {quality.truncated && <p className={styles.note}>{c.truncated}</p>}
    </section>
  )
}
