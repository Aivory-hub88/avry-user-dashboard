'use client'

import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import type { DimensionKey, ScoreDrivers } from '@/types/diagnostic'
import { humanizeDimensionKey } from '@/lib/resultFormatters'
import { DIM_CONSEQUENCE_CHAINS, formatConsequenceChain } from '@/lib/readinessNarrative'
import styles from './DimensionDrivers.module.css'

const DIMENSION_ORDER: DimensionKey[] = ['strategy', 'data', 'process', 'people', 'governance', 'security']

interface DimensionDriversProps {
  scoreDrivers: ScoreDrivers | null | undefined
  locale?: 'en' | 'id'
}

/**
 * Phase E1.2/E2.2 — score traceability drill-down. Each dimension row
 * expands to show the 2-3 answers that most raised/lowered it, plus that
 * dimension's consequence chain from DIM_CONSEQUENCE_CHAINS (readinessNarrative.ts,
 * shared with the PDF's "Score drivers" sub-list).
 *
 * Renders nothing when scoreDrivers is missing — old stored contexts (built
 * before this feature shipped) fall back to exactly the pre-E1.2 layout,
 * no crash (brief §8 exit gate: graceful degradation).
 */
export default function DimensionDrivers({ scoreDrivers, locale = 'en' }: DimensionDriversProps) {
  const [openKey, setOpenKey] = useState<DimensionKey | null>(null)

  if (!scoreDrivers) return null

  return (
    <div className={styles.container}>
      <span className={styles.heading}>{locale === 'id' ? 'Faktor skor: apa yang menggerakkan setiap dimensi' : 'Score drivers: what moved each dimension'}</span>
      <div className={styles.rows}>
        {DIMENSION_ORDER.map((key) => {
          const drivers = scoreDrivers[key]
          if (!drivers || drivers.length === 0) return null
          const isOpen = openKey === key
          const chain = DIM_CONSEQUENCE_CHAINS[locale][key]

          return (
            <div key={key} className={styles.row}>
              <button
                type="button"
                className={styles.rowHeader}
                onClick={() => setOpenKey(isOpen ? null : key)}
                aria-expanded={isOpen}
              >
                <span className={styles.rowLabel}>{humanizeDimensionKey(key, locale)}</span>
                <ChevronDown size={16} strokeWidth={1.75} aria-hidden="true" className={`${styles.chevron} ${isOpen ? styles.chevronOpen : ''}`} />
              </button>

              {isOpen && (
                <div className={styles.rowBody}>
                  <ul className={styles.driverList}>
                    {drivers.map((d, i) => (
                      <li key={i} className={styles.driverItem}>
                        <span
                          className={`${styles.driverIcon} ${d.direction === 'raised' ? styles.raised : styles.lowered}`}
                        >
                          {d.direction === 'raised' ? '↑' : '↓'}
                        </span>
                        <span className={styles.driverText}>{d.label}</span>
                      </li>
                    ))}
                  </ul>
                  {chain && (
                    <p className={styles.chainLine}>
                      <span className={styles.chainLabel}>{locale === 'id' ? 'Jika tidak ditangani: ' : 'If unaddressed: '}</span>
                      {formatConsequenceChain(chain)}
                    </p>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
