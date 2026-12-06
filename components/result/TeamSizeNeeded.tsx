import Link from 'next/link'
import type { TeamSizeNeeded as TeamSizeNeededData } from '@/types/diagnostic'
import styles from './TeamSizeNeeded.module.css'

const COPY = {
  en: {
    title: 'Return on investment needs your team size',
    body: 'You gave hours per person but not how many people do this work. A return figure built on a guess for team size would be wrong by a wide margin, so ROI, NPV and payback are not shown until it is known.',
    rangeTitle: 'What the labor value looks like by team size',
    people: (l: string) => `${l} people`,
    perYear: '/ year',
    note: 'Illustration only, from your hours and the labor rate. Not a forecast of return.',
    cta: 'Add team size',
  },
  id: {
    title: 'Pengembalian investasi butuh jumlah orang di tim Anda',
    body: 'Anda mengisi jam kerja per orang, tetapi belum berapa orang yang mengerjakannya. Angka pengembalian yang dibangun dari tebakan jumlah orang akan meleset jauh, jadi ROI, NPV, dan payback tidak ditampilkan sampai jumlahnya diketahui.',
    rangeTitle: 'Gambaran nilai tenaga kerja menurut ukuran tim',
    people: (l: string) => `${l} orang`,
    perYear: '/ tahun',
    note: 'Hanya ilustrasi dari jam kerja dan tarif tenaga kerja Anda. Bukan perkiraan pengembalian.',
    cta: 'Isi jumlah orang',
  },
} as const

export default function TeamSizeNeeded({
  data, locale, format,
}: { data: TeamSizeNeededData; locale: 'en' | 'id'; format: (v: number) => string }) {
  const c = COPY[locale]
  const bands = data.bands.filter(b => b.annualSavingsLocal != null)
  return (
    <div className={styles.wrap}>
      <h3 className={styles.title}>{c.title}</h3>
      <p className={styles.body}>{c.body}</p>
      {bands.length > 0 && (
        <div className={styles.range}>
          <p className={styles.rangeTitle}>{c.rangeTitle}</p>
          {bands.map(b => (
            <div key={b.label} className={styles.row}>
              <span className={styles.rowLabel}>{c.people(b.label)}</span>
              <span className={styles.rowValue}>{format(b.annualSavingsLocal as number)} {c.perYear}</span>
            </div>
          ))}
          <p className={styles.note}>{c.note}</p>
        </div>
      )}
      <Link href="/diagnostics/deep" className={styles.cta}>{c.cta}</Link>
    </div>
  )
}
