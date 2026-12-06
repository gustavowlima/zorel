// What a renderer is (spec 044 Appendix A): the model and the input code know only this interface, so a GPU backend can
// replace the Canvas 2D one without touching them. A renderer draws; it never changes the board and never handles input.
import type { Board, BoardElement, Rect } from "@zorel/board-core"
import type { SpatialIndex } from "@zorel/board-core"
import type { Viewport } from "./viewport"

/** Someone else's pointer on the board, in world coordinates. */
export interface RemoteCursor { x: number; y: number; name: string; hue: number; kind: "person" | "agent" }
/** An element an agent is working on: a ring in its colour and a label. */
export interface WorkingMark { id: string; hue: number; label: string }

/** The thin interactive layer: everything that changes faster than the scene (selection, handles, cursors). */
export interface Overlay {
  selection: ReadonlySet<string>
  /** Handles are drawn around this box (a single resizable selection). */
  handles: Rect | null
  marquee: Rect | null
  /** A shape being drawn, not yet in the board. */
  ghost: BoardElement | null
  working: readonly WorkingMark[]
  cursors: readonly RemoteCursor[]
}

export const emptyOverlay = (): Overlay => ({ selection: new Set(), handles: null, marquee: null, ghost: null, working: [], cursors: [] })

export interface FrameStats { lastDrawMs: number; drawn: number; total: number }

export interface Renderer {
  mount(host: HTMLElement): void
  setScene(board: Board, index: SpatialIndex): void
  setViewport(v: Viewport): void
  setOverlay(o: Overlay): void
  /** Re-read the host's size and the colour tokens (after a resize or a theme change). */
  refresh(): void
  stats(): FrameStats
  destroy(): void
}
