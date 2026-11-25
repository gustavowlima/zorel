// First-time tips as data (design spec §5.2), apart from how they draw (coachmark.tsx). The registry's order is the
// order they show; each names the screen element it points at, the corner radius that element really has (the
// highlight follows it) and, optionally, example prompts that fill the composer when tapped.
import type { MessageKey } from "@zorel/i18n"
import { radius } from "./theme.ts"

export type TipTarget = "menu" | "composer"
export type ExampleId = "summarize" | "message" | "research"

export type TipSpec = {
  readonly id: TipTarget // one tip per target today, so the target names it
  readonly shape: number // the target's own corner radius
  readonly title: MessageKey
  readonly body: MessageKey
  readonly examples?: readonly ExampleId[]
}

// The example prompts, shared by the composer tip and Início's "Start here" card.
export const EXAMPLES: readonly ExampleId[] = ["summarize", "message", "research"]
export const exampleKey = (id: ExampleId): MessageKey => `mobile.home.start.${id}`

export const TIPS: readonly TipSpec[] = [
  { id: "menu", shape: radius.round, title: "mobile.tour.menuTitle", body: "mobile.tour.menuBody" },
  { id: "composer", shape: radius.composer, title: "mobile.tour.composerTitle", body: "mobile.tour.composerBody", examples: EXAMPLES }
]

// Where the tour starts: the first tip not seen yet, or undefined when all were.
export function firstUnseen(seen: ReadonlySet<TipTarget>, tips: readonly TipSpec[] = TIPS): number | undefined {
  const at = tips.findIndex((tip) => !seen.has(tip.id))
  return at < 0 ? undefined : at
}

export type Rect = { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
export type Size = { readonly width: number; readonly height: number }
// The usable band of the screen (inside the safe areas).
export type Band = { readonly top: number; readonly bottom: number }

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi))

// The highlight: the target grown by `pad` on each side, kept on the screen, with the target's radius grown by the
// same pad (so the ring stays concentric with the element's own corners).
export function spotlight(target: Rect, shape: number, pad: number, screen: Size): Rect & { readonly radius: number } {
  const x = Math.max(0, target.x - pad)
  const y = Math.max(0, target.y - pad)
  const width = Math.min(screen.width, target.x + target.width + pad) - x
  const height = Math.min(screen.height, target.y + target.height + pad) - y
  return { x, y, width, height, radius: Math.min(shape + pad, width / 2, height / 2) }
}

export type Placement = { readonly side: "above" | "below"; readonly top: number; readonly arrowX: number }

// The card's place: below the target when it fits, else above, else on the roomier side clamped into the band. The
// card never covers the target when either side fits. `arrowX` is where the pointer sits, inside the card's own
// width (`cardX` is the card's left edge), aimed at the target's center and kept off the rounded corners by `inset`.
export function placeCard(target: Rect, card: Size, cardX: number, band: Band, gap: number, inset: number): Placement {
  const below = target.y + target.height + gap
  const above = target.y - gap - card.height
  const arrowX = clamp(target.x + target.width / 2 - cardX, inset, card.width - inset)
  if (below + card.height <= band.bottom) return { side: "below", top: below, arrowX }
  if (above >= band.top) return { side: "above", top: above, arrowX }
  const roomBelow = band.bottom - below
  const roomAbove = target.y - gap - band.top
  return roomBelow >= roomAbove
    ? { side: "below", top: clamp(below, band.top, band.bottom - card.height), arrowX }
    : { side: "above", top: clamp(above, band.top, band.bottom - card.height), arrowX }
}
