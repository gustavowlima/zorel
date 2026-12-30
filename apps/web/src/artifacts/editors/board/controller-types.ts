// Types and constants shared by the board controller and its base class.
import type { Board, BoardElement, ElementStyle, Point, Rect, TextAlign } from "@zorel/board-core"
import type { LiveRoom } from "../../shell/types"
import type { ArtifactRef } from "@zorel/client"
import type { ConnectorDrop } from "./connector-drag"
import type { BoardAnchor } from "./pins"
import type { Renderer } from "./renderer"
import type { Prefs } from "./tool-options/prefs"

export type Tool = "select" | "hand" | "note" | "text" | "rect" | "ellipse" | "diamond" | "shape" | "frame" | "arrow" | "freehand" | "comment"
export interface Editing { id: string; text: string; type: BoardElement["type"]; color: string; /** Screen box of the element, in host pixels. */ box: Rect; align: TextAlign; /** The element's style: the field shows its size, weight and colour. */ style: ElementStyle; /** A note's author line, kept visible under the field. */ author?: string }
export interface UiState { tool: Tool; selection: readonly string[]; canUndo: boolean; canRedo: boolean; zoom: number; editing: Editing | null; /** Elements on the board (the empty state shows at 0). */ count: number; /** Screen box of the selection (host pixels), for the bar that follows it. */ box: Rect | null; /** A drag, resize, pan or zoom is going on: floating bars hide. */ interacting: boolean; /** What the creation tools make next (the tool-options bar). */ prefs: Prefs }

export interface Options {
  room: LiveRoom
  readOnly: boolean
  host: HTMLElement
  renderer: Renderer
  onUi(state: UiState): void
  onSelection(ids: readonly string[], board: Board): void
  /** Uploads a picture and says which artifact it became and how big it is (default: the engine's artifact upload). */
  upload?(file: File): Promise<{ id: string; w: number; h: number }>
  /** Reads an image artifact back as a file, for a picture pasted from another board (default: from the engine). */
  readImage?(artifactId: string): Promise<File>
  /** Something the person should hear about (a refused or failed picture), as a message key. */
  onNotice?(key: "imageRefused" | "imageFailed"): void
  /** The menu asks for a picture: the UI opens its file picker and calls `addImages` with the answer. */
  onPickImage?(at: Point): void
  /** A connector was released on empty canvas: the UI offers a shape there and calls `completeDrop` with the pick. */
  onConnectorDrop?(drop: ConnectorDrop): void
  /** The link to an element of this board (the menu copies it). */
  itemLink?(elementId: string): string
  /** This board's own artifact id: it never embeds itself. */
  artifactId?: string
  /** The menu asks for an embed: the UI opens the picker and calls `addEmbed` with the answer. */
  onPickEmbed?(at: Point): void
  /** Opens the source of an embed (default: the app route of the reference). */
  openRef?(ref: ArtifactRef): void
  /** The person may comment (they can place and read pins) even when the board is read-only for them. */
  canComment?: boolean
  /** The person chose where a new comment goes (the comment tool, or "Comment" on a selection): the UI opens its composer on this anchor. */
  onPlacePin?(anchor: BoardAnchor): void
  /** A pin was dragged to a new place: the UI moves its thread to this anchor. */
  onMovePin?(threadId: string, anchor: BoardAnchor): void
  /** Who may move which pin (the author, or an editor); without it every pin can be moved when `onMovePin` is there. */
  canMovePin?(threadId: string): boolean
  /** A pin was clicked: the UI opens that thread. */
  onOpenPin?(threadId: string): void
  /** Delete was pressed with a pin open and nothing selected: the UI asks before the thread goes. */
  onDeletePin?(threadId: string): void
  /** The threads whose element or frame is gone from the board, each time that set changes (the comments host tells the engine). */
  onOrphans?(gone: ReadonlySet<string>): void
}

export const TOOL_ROW = 56 // px at the bottom that the floating tool row covers (viewport fit leaves them free)
export const LIVE_MS = 40 // a drag reaches the others about 25 times a second, and once exactly at the end
export const TEXTUAL = new Set(["note", "text", "rect", "ellipse", "diamond", "frame"])
/** What a double click can edit: the textual ones, plus a connector (its label). A new connector does not open the field by itself. */
export const EDITABLE = new Set([...TEXTUAL, "arrow"])
export const NO_HANDLES = new Set<BoardElement["type"]>(["arrow", "freehand"])
export const READ_ONLY_TOOLS = new Set<Tool>(["select", "hand"])
/** The id of the pin that stands for a comment being written (no thread yet). */
export const PENDING = "pending"
