// What an artifact with nothing to show draws on its paper: a few faint shapes per kind in the app's neutrals, the kind's own
// colour (`--kind`) for one detail. No text, no faces. Drawn on a 100 x 87 sheet whose
// lower fifth the stage crops, so every sheet reads as a page that goes on. One table by kind, so a new kind adds a row.
import type { ArtifactKind } from "@zorel/client"
import type { ReactNode } from "react"

// Calm on purpose: an empty artifact is a quiet page, never fake data. Three or four shapes, borders and fills at low alpha, the
// kind's colour for one detail at most (a selected cell is the one use of the accent).
const FAINT = "color-mix(in srgb, var(--color-text) 8%, transparent)"
const SOFT = "color-mix(in srgb, var(--color-text) 15%, transparent)"
const KIND = "color-mix(in srgb, var(--kind) 55%, transparent)"
const hexagon = (x: number, y: number, r: number) =>
  [0, 1, 2, 3, 4, 5].map((i) => `${(x + r * Math.sin((i * Math.PI) / 3)).toFixed(2)},${(y - r * Math.cos((i * Math.PI) / 3)).toFixed(2)}`).join(" ")
const bar = (x: number, y: number, w: number, fill = FAINT, h = 4) => <rect x={x} y={y} width={w} height={h} rx={h / 2} fill={fill} />
const hair = (y: number) => <line key={y} x1="0" y1={y} x2="100" y2={y} stroke={FAINT} strokeWidth=".8" />

const DOC = (
  <>
    {bar(10, 12, 38, SOFT, 5)}
    {bar(10, 26, 80)}
    {bar(10, 34, 52)}
  </>
)

const SHEET = (
  <>
    {[10, 22, 34, 46, 58].map((y) => hair(y))}
    {[18, 44, 70].map((x) => <line key={x} x1={x} y1="0" x2={x} y2="90" stroke={FAINT} strokeWidth=".8" />)}
    <rect x="44.5" y="22.5" width="25" height="11" fill="var(--color-accent-faint)" stroke="var(--color-accent)" strokeWidth="1.1" />
  </>
)

const TABLE = (
  <>
    <rect x="0" y="0" width="100" height="11" fill={FAINT} />
    {[22, 33, 44].map((y) => hair(y))}
  </>
)

const BOARD = (
  <>
    <rect x="6" y="9" width="88" height="62" rx="4" fill="none" stroke={FAINT} strokeWidth=".9" strokeDasharray="3 3" />
    <rect x="16" y="20" width="30" height="24" rx="3" fill={FAINT} stroke={KIND} strokeWidth=".8" />
    <polygon points={hexagon(40, 26, 2.4)} fill={KIND} />
  </>
)

const IMAGE = (
  <>
    <rect x="14" y="14" width="72" height="52" rx="3" fill="none" stroke={SOFT} strokeWidth=".9" />
    <path d="M14 66 38 40l14 16 10-10 24 20Z" fill={FAINT} stroke={SOFT} strokeWidth=".8" strokeLinejoin="round" />
    <polygon points={hexagon(68, 29, 5)} fill="none" stroke={KIND} strokeWidth="1" strokeLinejoin="round" />
  </>
)

// A page with a folded corner: the glyph of a PDF and of any other file (a hexagon inside).
const FOLD = "M31 10H59L72 23V80H31Z"
const PAGE = (
  <>
    <path d={FOLD} fill={FAINT} stroke={SOFT} strokeWidth=".9" strokeLinejoin="round" />
    <path d="M59 10v13h13" fill="none" stroke={SOFT} strokeWidth=".9" strokeLinejoin="round" />
  </>
)
const PDF = (
  <>
    {PAGE}
    <rect x="31" y="36" width="24" height="8" rx="2" fill={KIND} />
  </>
)
const FILE = (
  <>
    {PAGE}
    <polygon points={hexagon(51.5, 48, 8)} fill="none" stroke={KIND} strokeWidth="1.2" strokeLinejoin="round" />
  </>
)

const BLANKS: Readonly<Record<ArtifactKind, ReactNode>> = { document: DOC, html: DOC, sheet: SHEET, board: BOARD, diagram: BOARD, table: TABLE, image: IMAGE, pdf: PDF, file: FILE }

export function Blank({ kind }: { kind: ArtifactKind }) {
  return (
    <svg className="block size-full" data-part="blank" viewBox="0 0 100 87" preserveAspectRatio="xMidYMin slice" aria-hidden>
      {BLANKS[kind]}
    </svg>
  )
}
