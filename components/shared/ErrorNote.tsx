/**
 * A failure that belongs to one spot on a page (a list, a form), shown the way system apps do:
 * plain text where it happened, no tinted box. Say what failed and what to do. For a whole screen
 * that could not load, use a centred "unavailable" screen instead (see app/inbox/page.tsx).
 */
export default function ErrorNote({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <p role="alert" className={`text-[13px] leading-snug text-white/65 ${className}`}>
      {children}
    </p>
  )
}
