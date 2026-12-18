// What a renderer is (spec 044 Appendix A): the model and the input code know only this interface, so a GPU backend can
// replace the Canvas 2D one without touching them. A renderer draws; it never changes the board and never handles input.
import type { Board, BoardElement, Guide, Rect } from "@zorel/board-core"
import type { SpatialIndex } from "@zorel/board-core"
import type { ArtifactRef } from "@zorel/client"
import type { Anchor } from "./connector-handles"
import type { PinThread } from "./pins"
import type { Viewport } from "./viewport"

/** Someone else's pointer on the board, in world coordinates. */
export interface RemoteCursor { x: number; y: number; name: string; hue: number; kind: "person" | "agent" }
/** An element an agent is working on: a ring in its colour and a label. */
export interface WorkingMark { id: string; hue: number; label: string }

/** The thin interactive layer: everything that changes faster than the scene (selection, handles, cursors). */
export interface Overlay {
  selection: ReadonlySet<string>
  /** What other people have selected, in their colour. */
  remote: readonly { ids: readonly string[]; hue: number }[]
  /** Handles are drawn around this box (a single resizable selection). */
  handles: Rect | null
  /** "+" connect buttons are drawn around this box (a single selected shape, or the hovered one). */
  plus?: Rect | null
  marquee: Rect | null
  /** A frame whose title pill is hovered: its border is outlined softly. */
  hoverFrame?: string | null
  /**
   * Placement preview: the element a click would insert with the active creation tool, centred on the pointer at the tool's default
   * size and style (type, shape, x, y, w, h, style, text ""). Drawn at 55 % by the real drawers, no selection chrome, overlay layer only.
   * The input code sets it while a creation tool is active and clears it while dragging, editing, on pointer leave and for select/hand.
   */
  placement?: BoardElement | null
  /** The side of an item a dragged connector end would glue to: the item is outlined and the side marked. */
  anchor?: Anchor | null
  /** A shape being drawn, not yet in the board. */
  ghost: BoardElement | null
  working: readonly WorkingMark[]
  cursors: readonly RemoteCursor[]
  /** Alignment guides of a move or resize in progress (board coordinates): 1 screen px lines with end ticks, overlay layer only. */
  guides?: readonly Guide[]
  /** Comment pins: one per thread with a target. Their place is derived at draw time from the anchor, so they follow moved elements; they are never part of the scene. */
  pins?: readonly PinThread[]
  /** The pin of the thread that is open in the panel (or being written): drawn stronger and on top. */
  activePin?: string | null
}

export const emptyOverlay = (): Overlay => ({ selection: new Set(), remote: [], handles: null, marquee: null, ghost: null, working: [], cursors: [] })

export interface FrameStats { lastDrawMs: number; drawn: number; total: number }

export interface Renderer {
  mount(host: HTMLElement): void
  setScene(board: Board, index: SpatialIndex): void
  setViewport(v: Viewport): void
  setOverlay(o: Overlay): void
  /** Re-read the host's size and the colour tokens (after a resize or a theme change). */
  refresh(): void
  /** Asks the source of an embed again now and drops its cached picture (the Refresh button). */
  refreshEmbed?(ref: ArtifactRef): void
  stats(): FrameStats
  destroy(): void
}
