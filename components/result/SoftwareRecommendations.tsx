import AppIcon from './AppIcon'
import styles from './SoftwareRecommendations.module.css'

export interface SoftwareRow {
  name: string
  category: string
  reason: string
  vendorUrl: string
  price: string
  connects: boolean
}

export default function SoftwareRecommendations({
  title, intro, rows, connectsLabel, priceTitle, footnote,
}: {
  title: string
  intro: string
  rows: SoftwareRow[]
  connectsLabel: string
  priceTitle: string
  footnote: string
}) {
  return (
    <section className={styles.wrap} aria-label={title}>
      <h3 className={styles.title}>{title}</h3>
      <p className={styles.intro}>{intro}</p>
      <ul className={styles.list}>
        {rows.map(r => (
          <li key={r.name} className={styles.item}>
            <AppIcon name={r.name} />
            <div className={styles.body}>
              <div className={styles.head}>
                <span className={styles.name}>{r.name}</span>
                <span className={styles.price} title={priceTitle}>{r.price} *</span>
              </div>
              <div className={styles.meta}>
                <span>{r.category}</span>
                {r.connects && <span className={styles.connects}>{connectsLabel}</span>}
              </div>
              <p className={styles.reason}>{r.reason}</p>
              <a href={r.vendorUrl} target="_blank" rel="noopener noreferrer" className={styles.link}>
                <svg className={styles.linkIcon} width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path d="M6.5 9.5a3 3 0 0 0 4.24 0l2.26-2.26a3 3 0 0 0-4.24-4.24L7.5 4.26" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                  <path d="M9.5 6.5a3 3 0 0 0-4.24 0L3 8.76a3 3 0 0 0 4.24 4.24l1.26-1.26" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <span>{r.vendorUrl.replace('https://', '')}</span>
              </a>
            </div>
          </li>
        ))}
      </ul>
      <p className={styles.footnote}>{footnote}</p>
    </section>
  )
}
