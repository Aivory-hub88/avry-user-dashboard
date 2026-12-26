'use client'

/** The hours question of the Deep Diagnostic: one number field next to each problem the client listed. */

import { useId, useState, type ReactNode } from 'react'
import { readHoursField, writeHoursPerProblem } from '@/lib/hoursPerProblem'
import styles from './ChatDiagnostic.module.css'

const COPY = {
  en: {
    unit: 'hours', per: '/week', hint: 'Leave a field empty if you are not sure.', total: (n: string) => `Total ${n} hours/week`,
    bad: 'Use a number only, for example 10 or 7.5.', earlier: 'Your earlier answer', next: 'Continue', save: 'Save change', cancel: 'Cancel',
  },
  id: {
    unit: 'jam', per: '/minggu', hint: 'Kosongkan jika tidak yakin.', total: (n: string) => `Total ${n} jam/minggu`,
    bad: 'Isi dengan angka saja, misalnya 10 atau 7,5.', earlier: 'Jawaban Anda sebelumnya', next: 'Lanjut', save: 'Simpan perubahan', cancel: 'Batal',
  },
}

interface Props {
  problems: string[]
  initial: string[]
  /** An answer from the older text box, shown so nothing the client wrote is lost while filling the fields. */
  earlierText?: string
  locale: 'en' | 'id'
  isEdit: boolean
  /** Names the question while an earlier answer is being changed. */
  editingHead?: ReactNode
  firstInputRef?: (el: HTMLInputElement | null) => void
  onSubmit: (answer: string) => void
  onCancel: () => void
}

export default function HoursPerProblem({ problems, initial, earlierText, locale, isEdit, editingHead, firstInputRef, onSubmit, onCancel }: Props) {
  const c = COPY[locale]
  const id = useId()
  const [values, setValues] = useState(initial)
  const [showErrors, setShowErrors] = useState(false)
  const hours = values.map(readHoursField)
  const bad = hours.map((n) => Number.isNaN(n))
  const total = hours.reduce<number>((sum, n) => sum + (n && !Number.isNaN(n) ? n : 0), 0)
  const totalText = String(Math.round(total * 100) / 100)

  return (
    <form
      className={styles.composer}
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        if (bad.some(Boolean)) {
          setShowErrors(true)
          document.getElementById(`${id}-${bad.indexOf(true)}`)?.focus()
          return
        }
        onSubmit(writeHoursPerProblem(problems, values, locale))
      }}
    >
      {editingHead}
      {earlierText && <p className={styles.hoursEarlier}>{c.earlier}: {earlierText}</p>}
      <div className={styles.hoursList}>
        {problems.map((p, i) => (
          <div key={i} className={styles.hoursRow}>
            <label htmlFor={`${id}-${i}`} className={styles.hoursLabel}>{p}</label>
            <span className={styles.hoursField}>
              <input
                id={`${id}-${i}`}
                ref={i === 0 ? firstInputRef : undefined}
                className={`${styles.hoursInput} ${showErrors && bad[i] ? styles.hoursInputBad : ''}`}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                maxLength={7}
                value={values[i]}
                aria-describedby={`${id}-unit ${id}-note`}
                aria-invalid={showErrors && bad[i]}
                onChange={(e) => setValues(values.map((v, j) => (j === i ? e.target.value : v)))}
              />
              <span className={styles.hoursUnit} id={i === 0 ? `${id}-unit` : undefined}>{c.unit}<span className={styles.hoursPer}>{c.per}</span></span>
            </span>
          </div>
        ))}
      </div>
      <div className={`${styles.composerFoot} ${styles.hoursFoot}`}>
        <span id={`${id}-note`} className={showErrors && bad.some(Boolean) ? styles.err : styles.hint} role={showErrors && bad.some(Boolean) ? 'alert' : undefined}>
          {showErrors && bad.some(Boolean) ? c.bad : total > 0 ? c.total(locale === 'id' ? totalText.replace('.', ',') : totalText) : c.hint}
        </span>
        <span className={styles.spacer} />
        {isEdit && <button type="button" className={styles.ghost} onClick={onCancel}>{c.cancel}</button>}
        <button type="submit" className={styles.primary}>{isEdit ? c.save : c.next}</button>
      </div>
    </form>
  )
}
