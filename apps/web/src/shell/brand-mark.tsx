/** The Zorel mark: an agent's face in a speech bubble, with the rest of the team behind it. The same drawing as `public/brand/logo.svg`.
 * The eyes are their own group, so the sign-in panel can move them (`.zr-mark-eyes`). */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 112 112" aria-hidden>
      <path fill="#8fb9ff" d="M17 43C12 28 24 8 43 5C57 2 67 10 74 21L43 81C22 90 3 76 5 61C6 53 11 47 17 43Z" />
      <path fill="#2767d9" d="M20 57C20 34 43 20 70 20H79C96 20 106 33 106 49V55C106 71 96 81 81 84C77 94 66 98 52 98H43C34 98 27 102 23 104C21 105 20 103 20 100V93L21 90V62Z" />
      <path fill="#090f20" d="M20 61C20 45 32 35 48 35H69C83 35 92 44 92 57V62C92 74 84 81 72 81H48C35 81 26 86 20 94Z" />
      <g className="zr-mark-eyes" fill="#eee">
        <rect x="39.5" y="49" width="9" height="18" rx="4.5" />
        <rect x="62.5" y="49" width="9" height="18" rx="4.5" />
      </g>
    </svg>
  )
}
