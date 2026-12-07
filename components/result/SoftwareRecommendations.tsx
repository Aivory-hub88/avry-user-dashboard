import AppIcon from './AppIcon'
import styles from './SoftwareRecommendations.module.css'
import { formatPick, aivoryIntegrationLabel, type selectSoftwareForContext } from '@/lib/softwareCatalog'
import { getRate } from '@/lib/liveRates'

type Picks = ReturnType<typeof selectSoftwareForContext>

const COPY = {
  en: {
    title: 'Recommended SDK & Software',
    intro: 'Matched to your diagnostic answers — chosen so your transformation can start with the simplest possible implementation first, then scale as needed.',
    priceTitle: 'Public entry-tier price, subject to change',
    footnote: '* Public entry-tier prices, implementation cost not included. The unit is stated on each price: /user/mo is per single user (multiply by your user count), /employee/mo is per employee, /outlet/mo per outlet, and (team plan) already covers a team; payment gateways and APIs charge per transaction or per use. Prices change at any time — always verify with the official vendor before purchasing.',
  },
  id: {
    title: 'Rekomendasi SDK & Software',
    intro: 'Dicocokkan dengan jawaban diagnostik Anda — dipilih agar transformasi bisa dimulai dari implementasi yang paling simpel dulu, baru ditingkatkan sesuai kebutuhan.',
    priceTitle: 'Harga entry-tier publik, dapat berubah',
    footnote: '* Harga entry-tier publik dan belum termasuk biaya implementasi. Satuannya tertera pada tiap harga: /pengguna/bln dihitung per satu pengguna (kalikan jumlah pengguna Anda), /karyawan/bln per satu karyawan, /outlet/bln per outlet, dan (paket tim) sudah mencakup satu tim; payment gateway dan API dikenakan biaya per transaksi atau per pemakaian. Harga dapat berubah sewaktu-waktu — selalu verifikasi ke vendor resmi sebelum membeli.',
  },
}

/** The one software list: the diagnostic result and the blueprint both render this. */
export default function SoftwareRecommendations({
  picks, currencyCode, locale,
}: {
  picks: Picks
  currencyCode: Parameters<typeof formatPick>[1]
  locale: string
}) {
  if (picks.length === 0) return null
  const lang = locale === 'id' ? 'id' : 'en'
  const copy = COPY[lang]
  const rate = getRate(currencyCode)
  return (
    <section className={styles.wrap} aria-label={copy.title}>
      <h3 className={styles.title}>{copy.title}</h3>
      <p className={styles.intro}>{copy.intro}</p>
      <ul className={styles.list}>
        {picks.map(pick => (
          <li key={pick.name} className={styles.item}>
            <AppIcon name={pick.name} />
            <div className={styles.body}>
              <div className={styles.head}>
                <span className={styles.name}>{pick.name}</span>
                <span className={styles.price} title={copy.priceTitle}>{formatPick(pick, currencyCode, rate, lang)} *</span>
              </div>
              <div className={styles.meta}>
                <span>{pick.category[lang]}</span>
                {pick.aivoryIntegration && <span className={styles.connects}>{aivoryIntegrationLabel(lang)}</span>}
              </div>
              <p className={styles.reason}>{pick.reason[lang]}</p>
              <a href={pick.vendorUrl} target="_blank" rel="noopener noreferrer" className={styles.link}>
                <svg className={styles.linkIcon} width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path d="M6.5 9.5a3 3 0 0 0 4.24 0l2.26-2.26a3 3 0 0 0-4.24-4.24L7.5 4.26" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                  <path d="M9.5 6.5a3 3 0 0 0-4.24 0L3 8.76a3 3 0 0 0 4.24 4.24l1.26-1.26" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <span>{pick.vendorUrl.replace('https://', '')}</span>
              </a>
            </div>
          </li>
        ))}
      </ul>
      <p className={styles.footnote}>{copy.footnote}</p>
    </section>
  )
}
