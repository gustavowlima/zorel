// The Zorel mark (design DeskSidebar s-logo and the first run's hero): a core with two orbiting arcs. Sized by its class.
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 100 100" aria-hidden>
      <circle cx="50" cy="50" r="11" fill="currentColor" />
      <path d="M18 50a32 32 0 0 1 32-32" stroke="currentColor" strokeWidth="9" strokeLinecap="round" fill="none" />
      <circle cx="50" cy="18" r="7" fill="currentColor" />
      <path d="M82 50a32 32 0 0 1-32 32" stroke="currentColor" strokeWidth="9" strokeLinecap="round" fill="none" />
      <circle cx="50" cy="82" r="7" fill="currentColor" />
    </svg>
  )
}
