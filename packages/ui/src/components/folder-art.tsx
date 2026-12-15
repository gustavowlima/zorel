import { useId } from "react"
import { cx } from "../cx.ts"

export type FolderArtState = "filled" | "empty" | "restricted"

// The lift on hover: the stage's card is the `group`; transform only, off under reduced motion.
const LIFT = "transition-transform duration-(--dur-fast) ease-out motion-reduce:transition-none motion-reduce:group-hover:translate-y-0"
const SHEET_LIFT = cx(LIFT, "group-hover:-translate-y-[3px]")
const FLAP_LIFT = cx(LIFT, "group-hover:-translate-y-[1.5px]")

const SURFACE = "var(--color-bg-surface)"
const KIND = "var(--kind, var(--color-text-dim))"
const mix = (colour: string, pct: number, into: string) => `color-mix(in srgb, ${colour} ${pct}%, ${into})`

// Three paper sheets behind the flap: x, rotation (degrees), height.
const SHEETS = [{ x: 42, turn: -1.5, top: 31 }, { x: 48, turn: 1, top: 28 }] as const

/**
 * The folder drawn on a card's stage (16:10 viewBox, scales with the stage): back plate with its tab, paper sheets peeking out
 * (none when empty), a front flap with an edge highlight, a lock badge when restricted. Colours come
 * from the nearest `data-kind` (`--kind`) and the surface tokens; no text, no faces. `seed` mirrors the sheets.
 */
export function FolderArt({ state, seed = 0, className }: { state: FolderArtState; seed?: number; className?: string }) {
  const id = useId().replaceAll(":", "")
  const flip = seed % 2 === 1 ? -1 : 1
  const flap = `fa-flap-${id}`
  return (
    <svg viewBox="-20 -6 200 125" preserveAspectRatio="xMidYMid meet" className={cx("zr-folder-art size-full", className)} aria-hidden data-state={state}>
      <defs>
        <linearGradient id={flap} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={mix(KIND, 62, SURFACE)} />
          <stop offset="1" stopColor={mix(KIND, 44, SURFACE)} />
        </linearGradient>
      </defs>
            <path d="M30 30a6 6 0 0 1 6-6h24a6 6 0 0 1 4.6 2.2L69 32h55a6 6 0 0 1 6 6v44a6 6 0 0 1-6 6H36a6 6 0 0 1-6-6Z" fill={mix(KIND, 30, "black")} stroke={mix(KIND, 55, "transparent")} strokeWidth="0.8" />
      {state === "filled" &&
        SHEETS.map((s, i) => (
          <g key={s.x} className={SHEET_LIFT} style={{ transitionDelay: `${i * 20}ms` }}>
            <rect x={s.x} y={s.top} width="68" height="50" rx="3" transform={`rotate(${s.turn * flip} ${s.x + 34} 80)`} fill={mix("var(--color-text)", 34 - i * 8, SURFACE)} stroke="var(--color-border-strong)" strokeWidth="0.7" />
          </g>
        ))}
      <g className={FLAP_LIFT}>
        <path d="M30 42a6 6 0 0 1 6-6h88a6 6 0 0 1 6 6v40a6 6 0 0 1-6 6H36a6 6 0 0 1-6-6Z" fill={`url(#${flap})`} fillOpacity={state === "empty" ? 0.82 : 1} />
        <path d="M36.5 36.6h87" stroke="white" strokeOpacity="0.35" strokeWidth="0.9" strokeLinecap="round" />
        <path d="M30.5 42.5a5.5 5.5 0 0 1 5.5-5.5h88a5.5 5.5 0 0 1 5.5 5.5" fill="none" stroke="white" strokeOpacity="0.2" strokeWidth="0.7" />
        {state === "restricted" ? (
          <g>
            <circle cx="80" cy="62" r="12" fill={mix("var(--color-bg-canvas)", 55, "transparent")} stroke="var(--color-border-strong)" strokeWidth="0.7" />
            <path d="M75.5 61v-2.6a4.5 4.5 0 0 1 9 0V61" fill="none" stroke="var(--color-text)" strokeOpacity="0.85" strokeWidth="1.4" strokeLinecap="round" />
            <rect x="73.5" y="60.8" width="13" height="9" rx="2" fill="var(--color-text)" fillOpacity="0.85" />
          </g>
        ) : null}
      </g>
    </svg>
  )
}
