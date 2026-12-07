import Link from 'next/link'
import type { ReactNode } from 'react'
import styles from './GenerateButton.module.css'

/** Every "Generate …" action uses this. Pass `href` for navigation, `onClick` otherwise. */
export default function GenerateButton({
  children, href, onClick, disabled, busy, size = 'default', title,
}: {
  children: ReactNode
  href?: string
  onClick?: () => void
  disabled?: boolean
  busy?: boolean
  size?: 'default' | 'small'
  title?: string
}) {
  const classes = size === 'small' ? `${styles.button} ${styles.small}` : styles.button
  const content = (
    <>
      <span>{children}</span>
      <svg className={styles.arrow} width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M3 8h10M9 3.5 13.5 8 9 12.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </>
  )
  if (href) return <Link href={href} className={classes} title={title}>{content}</Link>
  return (
    <button type="button" className={classes} onClick={onClick} disabled={disabled || busy} aria-busy={busy} title={title}>
      {content}
    </button>
  )
}
