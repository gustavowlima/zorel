// The base of the board controller: scene, viewport, tools, selection, comment pins and the draft/commit write path.
// The user-facing actions (text editing, clipboard, pictures, embeds) are in controller.ts, which extends this.
import { aliasesOf, alignBoard, type Board, type BoardElement, boundsOf, byId, copyBoard, isLocked, routeBoard, type ElementStyle, type LockMode, pasteBoard, resolveStyle, type ShapeKind, SpatialIndex, type Point, type Rect, type StackMove, type StylePatch, type TextAlign } from "@zorel/board-core"
import { restack as restackDoc } from "@zorel/board-core/yjs"
import type * as Y from "yjs"
import type { ConnectorDrop } from "./connector-drag"
import { type Anchor, type Grab, grabOf, plusBoxOf } from "./connector-handles"
import { defaultBox, duplicate, propsOn, editElements, type ElementProps, groupElements, newElement, PROP_KEYS, removeElements, setColor, setText, boxOf, ungroupElements, unlockAll } from "./edit-ops"
import { FRAME_TAB, frameTab, tabReach, onTab } from "./frame-tab"
import { saveBlob, selectionSvg, svgToPng, writeClipboard } from "./export-image"
import { fitSize, isImageFile, uploadImage } from "./images"
import { linkOfRef, refOfLink, routeOfRef } from "../../shared/embed/ref-address"
import { announce, othersOf } from "./presence"
import { emptyOverlay, type Overlay, type Renderer } from "./renderer"
import { LOCAL, observeBoard, readBoard, undoManagerOf, writeBoard } from "./scene-sync"
import { loadPrefs, patchPrefs, type PrefTool, type Prefs, savePrefs, styledElement } from "./tool-options/prefs"
import type { Guide } from "@zorel/board-core"
import type { SnapEnv } from "./snap-session"
import { anchorFor, type BoardAnchor, goneThreads, keepOrphans, type Pin, pinAt, type PinThread, pinsOf, pinThreads, tipOf } from "./pins"
import { TOOLS } from "./tools"
import { fit, type Viewport, identity, pan, toWorld, visibleRect, zoomAt } from "./viewport"
import type { LiveRoom } from "../../shell/types"
import type { ArtifactRef, Thread } from "@zorel/client"
import { LIVE_MS, NO_HANDLES, PENDING, READ_ONLY_TOOLS, TEXTUAL, TOOL_ROW, type Editing, type Options, type Tool, type UiState } from "./controller-types"

export class BoardCore {
  board: Board = { background: "default", elements: [] }
  tool: Tool = "select"
  selection = new Set<string>()
  viewport: Viewport = identity()
  protected draft: Board | null = null
  protected index = new SpatialIndex(this.board)
  protected ghost: BoardElement | null = null
  protected marquee: Rect | null = null
  protected editing: Editing | null = null
  protected pointer: Point | null = null
  protected placement: BoardElement | null = null
  protected hoverFrame: string | null = null
  protected uiFrame = 0
  protected interacting = false
  protected anchor: Anchor | null = null
  protected pins: PinThread[] = []
  /** Where each thread's target was last seen on the board, for the pin of a target that is gone. */
  protected seenTips = new Map<string, Point>()
  protected activePin: string | null = null
  /** A pin being dragged: it is drawn with its corner at `tip` instead of at its anchor. Kept after the drop until the threads update. */
  protected pinDrag: { id: string; tip: Point } | null = null
  protected pending: BoardAnchor | null = null
  protected gone: ReadonlySet<string> = new Set()
  protected threads: readonly Thread[] = []
  protected shapes: { board: Board; map: ReadonlyMap<string, BoardElement> } | null = null
  /** Alignment guides of the drag in progress (drawn on the overlay), and whether snapping is off (Alt/Option or Mod held, set by the input code). */
  guides: readonly Guide[] = []
  noSnap = false
  prefs: Prefs = loadPrefs()
  protected liveTimer: ReturnType<typeof setTimeout> | null = null
  protected frame = 0
  protected fitted = false
  protected pendingFocus: string | null = null
  protected joined = false
  protected pasted = { text: "", count: 0 }
  protected uploading = 0
  protected readonly undoManager: Y.UndoManager
  protected readonly stops: Array<() => void> = []
  readonly doc: Y.Doc

  constructor(protected readonly o: Options) {
    this.doc = o.room.doc
    this.undoManager = undoManagerOf(this.doc)
    this.undoManager.on("stack-item-added", () => this.emitUi())
    this.undoManager.on("stack-item-popped", () => this.emitUi())
    this.stops.push(observeBoard(this.doc, () => this.later()), o.room.awareness.onChange(() => this.overlay()))
    this.sync()
  }

  get canEdit(): boolean { return !this.o.readOnly }
  get canComment(): boolean { return !!this.o.canComment }
  /** Whether the person may pick `tool`: everything when they can edit, else the viewing tools (and comment when they may). */
  canUse(tool: Tool): boolean { return !this.o.readOnly || READ_ONLY_TOOLS.has(tool) || (tool === "comment" && this.canComment) }
  get shown(): Board { return this.draft ?? this.board }
  get size(): { w: number; h: number } { return { w: this.o.host.clientWidth, h: this.o.host.clientHeight } }
  newId = (): string => crypto.randomUUID()

  // ---- state in, state out

  /** One read of the doc per animation frame, however many updates arrived. */
  protected later(): void {
    if (!this.frame) this.frame = requestAnimationFrame(() => { this.frame = 0; this.sync() })
  }

  sync(): void {
    this.board = readBoard(this.doc)
    const alive = new Set(this.board.elements.map((e) => e.id))
    const kept = [...this.selection].filter((id) => alive.has(id))
    if (kept.length !== this.selection.size) { this.selection = new Set(kept); this.o.onSelection(kept, this.board) }
    if (!this.fitted && this.board.elements.length) { this.fitted = true; this.fitAll() }
    this.scene()
    if (this.pendingFocus) this.focusOn(this.pendingFocus)
    this.reportOrphans()
  }

  protected scene(): void {
    this.index = new SpatialIndex(this.shown)
    this.o.renderer.setScene(this.shown, this.index)
    this.overlay()
    this.emitUi()
  }

  protected overlay(): void {
    const sel = this.selection
    const one = sel.size === 1 ? this.shown.elements.find((e) => sel.has(e.id)) : undefined
    const others = othersOf(this.o.room, this.shown)
    const overlay: Overlay = {
      ...emptyOverlay(), selection: sel, remote: others.remote, marquee: this.marquee, ghost: this.ghost, placement: this.placement, hoverFrame: this.hoverFrame, anchor: this.anchor, guides: this.guides, working: others.working, cursors: others.cursors,
      pins: this.pending ? [...this.pinsKept(), { id: PENDING, anchor: this.pending, replies: 0, resolved: false }] : this.pinsKept(), activePin: this.pending ? PENDING : this.activePin,
      handles: one ? this.resizeBox() : null,
      plus: this.interacting || this.editing ? null : plusBoxOf(one, this.canEdit, this.shown)
    }
    this.o.renderer.setOverlay(overlay)
  }

  protected emitUi(): void {
    this.o.onUi({ tool: this.tool, selection: [...this.selection], canUndo: this.undoManager.canUndo(), canRedo: this.undoManager.canRedo(), zoom: this.viewport.zoom, editing: this.editing && this.editingBox(this.editing), count: this.shown.elements.length, box: this.screenBox(), interacting: this.interacting, prefs: this.prefs })
  }

  /** The selection's box in host pixels, or null with nothing selected. */
  protected screenBox(): Rect | null {
    const r = this.selection.size ? boxOf(this.shown, this.selection) : null
    const z = this.viewport.zoom
    // A selected frame's title sits above its corner: the bar clears it, so a double click on the title is not caught by the bar.
    const tab = Math.max(0, ...this.shown.elements.filter((e) => this.selection.has(e.id) && e.type === "frame" && e.text && e.y <= (r?.y ?? 0)).map((e) => tabReach(e, z, this.around()) * z))
    return r ? { x: r.x * z + this.viewport.panX, y: r.y * z + this.viewport.panY - tab, w: r.w * z, h: r.h * z + tab } : null
  }

  /** What a frame's title looks at for its room (see `frameTab`). */
  protected around() { return { index: this.index, shapes: this.shapesOf() } }

  protected editingBox(e: Editing): Editing {
    const el = this.shown.elements.find((x) => x.id === e.id)
    if (!el) return e
    const z = this.viewport.zoom
    // A connector\'s text is its label chip on the path: the field opens centred on it.
    if (el.type === "arrow") { const at = routeBoard(this.shown).routes.get(el.id)?.labelAt ?? { x: el.x, y: el.y }; return { ...e, box: { x: at.x * z + this.viewport.panX, y: at.y * z + this.viewport.panY - 10, w: 0, h: 20 } } }
    // A frame\'s text is its title above the top-left corner (see `frameTab`), so the field opens there, not inside the frame. A title shrunk to fit is still typed at a readable size, sitting on the same bottom edge.
    if (el.type === "frame") {
      const { box } = frameTab(el, z, this.around())
      const h = Math.max(box.h * z, FRAME_TAB.minHeight)
      return { ...e, box: { x: box.x * z + this.viewport.panX, y: (box.y + box.h) * z + this.viewport.panY - h, w: 0, h } }
    }
    return { ...e, box: { x: el.x * z + this.viewport.panX, y: el.y * z + this.viewport.panY, w: el.w * z, h: el.h * z } }
  }

  // ---- viewport

  protected setViewport(v: Viewport): void {
    this.viewport = v
    this.o.renderer.setViewport(v)
    // A wheel burst sends several events per frame: the canvas follows each one, the React side (bars, zoom label) once per frame.
    if (!this.uiFrame) this.uiFrame = requestAnimationFrame(() => { this.uiFrame = 0; this.emitUi() })
  }
  /** Selects an element and brings it to the middle of the view at the current zoom (the find bar's step). */
  reveal(id: string): void {
    const box = boxOf(this.shown, new Set([id]))
    if (!box) return
    this.select([id])
    this.centerOn({ x: box.x + box.w / 2, y: box.y + box.h / 2 })
  }
  /** Moves the view so the world point is at the centre of the screen (the minimap's click and drag). */
  centerOn(p: Point): void { const z = this.viewport.zoom; this.setViewport({ zoom: z, panX: this.size.w / 2 - p.x * z, panY: this.size.h / 2 - p.y * z }) }
  panBy(dx: number, dy: number): void { this.setViewport(pan(this.viewport, dx, dy)) }
  zoomBy(factor: number, at: Point = { x: this.size.w / 2, y: this.size.h / 2 }): void { this.setViewport(zoomAt(this.viewport, factor, at)) }
  fitAll(): void {
    const all = boxOf(this.board, new Set(this.board.elements.map((e) => e.id)))
    this.setViewport(fit(all, this.size.w, this.size.h, 64, TOOL_ROW))
  }
  /** Selects an element and fits it in view (a deep link). Not on the board yet: tried again at the next sync. False when pending. */
  focusOn(id: string): boolean {
    const box = this.board.elements.some((e) => e.id === id) ? boxOf(this.board, new Set([id])) : null
    this.pendingFocus = box ? null : id
    if (!box) return false
    this.fitted = true
    this.select([id])
    this.setViewport(fit(box, this.size.w, this.size.h, 64, TOOL_ROW))
    return true
  }
  world(screen: Point): Point { return toWorld(this.viewport, screen) }

  // ---- tools and selection

  setTool(tool: Tool): void {
    if (!this.canUse(tool)) return
    this.tool = tool
    this.setPlacement(null)
    this.emitUi()
  }

  /** The person is dragging, resizing or panning: floating bars hide until it ends. */
  setInteracting(on: boolean): void { if (on !== this.interacting) { this.interacting = on; this.overlay(); this.emitUi() } }

  // ---- what the creation tools make (tool-options bar) and the placement preview

  /** Sets the options of a creation tool (remembered on this computer); an `undefined` value clears one. */
  setPrefs(tool: PrefTool, patch: Readonly<Record<string, unknown>>): void {
    this.prefs = patchPrefs(this.prefs, tool, patch)
    savePrefs(this.prefs)
    this.placement = null
    this.emitUi()
  }
  /** Picks a shape kind for the shape tool and activates it. */
  chooseShape(kind: string): void { this.setPrefs("shape", { shape: kind }); this.setTool("shape") }
  /** A new element of the type, styled by the options of the tool that makes it. */
  styled(el: BoardElement): BoardElement { return styledElement(el, this.prefs, this.tool === "shape", this.authorName()) }
  /** The display name the room shows for this person (their live presence), or undefined before they have joined. */
  authorName(): string | undefined { return this.o.room.awareness.states().get(this.o.room.doc.clientID)?.name }

  /** What a click with the active creation tool inserts at `p`: type, default size centred on `p`, the tool's style. Null for other tools. */
  placementAt(p: Point): BoardElement | null {
    const type = TOOLS[this.tool].makes
    return type && this.canEdit && !this.editing ? this.styled(newElement(type, defaultBox(type, p), this.newId())) : null
  }
  /** The frame whose title (drawn above its top-left corner) is under `p`. */
  tabAt(p: Point): string | null {
    return this.board.elements.find((el) => el.type === "frame" && el.text && onTab(el, this.viewport.zoom, p, this.around()))?.id ?? null
  }
  /** Outlines the frame whose title is hovered (overlay only). */
  setHoverFrame(id: string | null): void { if (id !== this.hoverFrame) { this.hoverFrame = id; this.overlay() } }
  /** Shows (or clears) the placement preview on the overlay layer only. */
  setPlacement(el: BoardElement | null): void { if (el || this.placement) { this.placement = el; this.overlay() } }

  select(ids: Iterable<string>): void {
    this.selection = new Set(ids)
    this.overlay()
    this.emitUi()
    this.o.onSelection([...this.selection], this.shown)
    announce(this.o.room, this.pointer, [...this.selection])
  }

  /** The topmost element under `p`; `slopPx` is how far from it still counts (screen pixels), `accept` skips elements. */
  hit(p: Point, slopPx = 6, accept?: (el: BoardElement) => boolean): string | null { return this.index.hit(p, slopPx / this.viewport.zoom, accept) }
  /** What `p` grabs on the single selected element: a "+" dot, a connector's end or segment handle. Null while editing text or read-only. */
  grabAt(p: Point): Grab | null {
    const one = this.canEdit && !this.editing && this.selection.size === 1 ? this.shown.elements.find((e) => this.selection.has(e.id)) : undefined
    return one ? grabOf(one, one.type === "arrow" ? byId(this.shown) : new Map(), p, this.viewport.zoom, this.shown) : null
  }
  /** The side of an item a connector would glue to (highlighted on the overlay while a connector end is dragged); null clears it. */
  setAnchor(a: Anchor | null): void { this.anchor = a; this.overlay() }
  /** The box whose resize handles are live: one selected element that can be resized (not an arrow or a pencil stroke), editable. */
  resizeBox(): Rect | null {
    if (!this.canEdit || this.selection.size !== 1) return null
    const one = this.shown.elements.find((e) => this.selection.has(e.id))
    return one && !NO_HANDLES.has(one.type) && !isLocked(one, this.shown) ? { x: one.x, y: one.y, w: one.w, h: one.h } : null
  }
  /** What a drag snaps against: the scene, its index and the visible rectangle; null while snapping is off. */
  get snapEnv(): SnapEnv | null {
    const z = this.viewport.zoom
    return this.noSnap ? null : { board: this.shown, index: this.index, zoom: z, view: { x: -this.viewport.panX / z, y: -this.viewport.panY / z, w: this.size.w / z, h: this.size.h / z } }
  }
  /** Ends the guides of a drag (the overlay is redrawn by the next draft or commit; pass `redraw` when none follows). */
  clearGuides(redraw = false): void { if (this.guides.length) { this.guides = []; if (redraw) this.overlay() } }
  marqueeIds(r: Rect): string[] { return this.index.marquee(r, "inside") }

  setGhost(g: BoardElement | null): void { this.ghost = g; this.overlay() }
  setMarquee(r: Rect | null): void { this.marquee = r; this.overlay() }
  /** The element the pointer rests on (select tool, no drag): outlined softly. */
  setPointer(p: Point | null): void { this.pointer = p; announce(this.o.room, p, [...this.selection]) }

  // ---- comments: pins on the overlay (the threads live in the comment store, never in the doc)

  /** The board's elements by id, kept while the scene is the same one (a pointer move asks often). */
  protected shapesOf(): ReadonlyMap<string, BoardElement> {
    const board = this.shown
    if (this.shapes?.board !== board) this.shapes = { board, map: byId(board) }
    return this.shapes.map
  }

  /** The threads to pin: `showResolved` is the panel's filter, `active` the thread open in the panel (it always shows). */
  setComments(threads: readonly Thread[], showResolved: boolean, active: string | null): void {
    this.threads = threads
    this.pins = pinThreads(threads, showResolved, active)
    this.activePin = active
    this.pinDrag = null // the threads now say where the pin is
    this.reportOrphans()
    this.overlay()
  }

  /** The pins with the orphaned ones moved to where they were last seen (dim, dashed). */
  protected pinsKept(): PinThread[] {
    const kept = this.pins.length ? keepOrphans(this.pins, this.shapesOf(), this.viewport.zoom, this.seenTips) : this.pins
    const drag = this.pinDrag
    return drag ? kept.map((t) => (t.id === drag.id ? { ...t, anchor: { kind: "board", v: 1, point: drag.tip } as BoardAnchor } : t)) : kept
  }

  /** Marks the place a new comment is being written (a pin in the active style), or clears it. */
  setPending(anchor: BoardAnchor | null): void { if (anchor !== this.pending) { this.pending = anchor; this.overlay() } }

  /** Tells the UI which threads lost their target, when that set changes. Not before the board has content (a live room may still be filling). */
  protected reportOrphans(): void {
    if (!this.o.onOrphans || !this.fitted || (!this.threads.length && !this.gone.size)) return
    const gone = goneThreads(this.threads, byId(this.board))
    if (gone.size === this.gone.size && [...gone].every((id) => this.gone.has(id))) return
    this.gone = gone
    this.o.onOrphans(gone)
  }

  /** The pin under `p` (a world point), if any. Pins are above the elements. */
  pinAt(p: Point): Pin | null {
    if (!this.pins.length) return null
    const z = this.viewport.zoom
    return pinAt(pinsOf(this.pinsKept(), this.shapesOf(), z, visibleRect(this.viewport, this.size.w, this.size.h), this.activePin), p, z)
  }
  /** An open pin is what the keys act on, so nothing else stays selected. */
  openPin(id: string): void { this.select([]); this.o.onOpenPin?.(id) }
  /** The pin of `id` may be dragged to a new place (the host says who may move which thread). */
  canMovePin(id: string): boolean { return !!this.o.onMovePin && (this.o.canMovePin?.(id) ?? true) }
  /** The anchor the thread has now (a drag keeps its element when dropped on it). */
  pinAnchor(id: string): BoardAnchor | null { return this.pins.find((t) => t.id === id)?.anchor ?? null }
  /** Draws the pin of `id` with its corner at `tip` (a drag in progress), or back at its anchor with null. */
  dragPin(id: string, tip: Point | null): void { this.pinDrag = tip ? { id, tip } : null; this.overlay() }
  /** The drag ended on `anchor`: the host moves the thread. The pin stays where it was dropped until the threads update. */
  movePin(id: string, anchor: BoardAnchor): void { this.o.onMovePin?.(id, anchor) }

  /** A comment on `target` (an element or frame) or, with none, on the empty canvas at `p`: the UI opens its composer. */
  commentOn(target: BoardElement | null, p: Point): void {
    if (this.canComment) this.o.onPlacePin?.(anchorFor(target, p))
  }
  /** Comment on the selected element, with the pin where the person asked (the right-click point; else the element's corner). */
  commentOnSelection(at?: Point): void {
    const [el] = this.selectedElements()
    if (el && this.selection.size === 1) this.commentOn(el, at ?? { x: el.x, y: el.y })
  }
  /** The anchor of the one selected element, for the shortcut; null with none or several selected. */
  selectionAnchor(): BoardAnchor | null {
    const [el] = this.selectedElements()
    return el && this.selection.size === 1 ? anchorFor(el, { x: el.x, y: el.y }) : null
  }
  /** Takes the view to a thread's target (an element is selected and fitted, a point is centred at the current zoom). False when it is gone. */
  locate(anchor: BoardAnchor): boolean {
    const id = anchor.element ?? anchor.frame
    if (id !== undefined) return !!this.elementAt(id) && this.focusOn(id)
    if (!anchor.point) return false
    const z = this.viewport.zoom
    this.fitted = true
    this.setViewport({ zoom: z, panX: this.size.w / 2 - anchor.point.x * z, panY: (this.size.h - TOOL_ROW) / 2 - anchor.point.y * z })
    return true
  }
  /** Where a thread sits in reading order (top to bottom, then left to right), for "sort by position"; undefined when its target is gone. */
  rank(anchor: BoardAnchor): number | undefined {
    const tip = tipOf(anchor, this.shapesOf(), 1)
    return tip ? Math.round(tip.y) * 2e7 + Math.round(tip.x) : undefined
  }

  // ---- writes

  /** Shows `next` at once and sends it to the others at a throttled rate. */
  setDraft(next: Board): void {
    this.draft = next
    this.scene()
    if (!this.liveTimer) this.liveTimer = setTimeout(() => { this.liveTimer = null; if (this.draft) this.write(this.draft) }, LIVE_MS)
  }

  /** Drops the draft of a drag cancelled with Esc: the scene returns to `base` (what the drag started from), also in the doc if a live write already went out. */
  cancelDraft(base: Board): void {
    if (this.liveTimer) clearTimeout(this.liveTimer)
    this.liveTimer = null
    this.draft = null
    if (this.board !== base) this.write(base)
    this.undoManager.stopCapturing()
    this.scene()
  }

  commitDraft(): void {
    if (this.liveTimer) clearTimeout(this.liveTimer)
    this.liveTimer = null
    const d = this.draft
    this.draft = null
    if (d) this.commit(d)
    this.undoManager.stopCapturing()
  }

  protected write(next: Board): void {
    if (!this.canEdit) return
    this.fitted = true // the person is drawing: the first element must not zoom the view onto itself
    writeBoard(this.doc, this.board, next)
    this.board = next
  }

  /** One discrete change: written at once, its own undo unit. */
  commit(next: Board, joinNext = false): void {
    if (!this.joined) this.undoManager.stopCapturing()
    this.joined = false
    this.write(next)
    if (joinNext) this.joined = true // the next write (the first typing in a new element) is part of this unit
    else this.undoManager.stopCapturing()
    this.scene()
  }


  /** The selected elements as they are on screen (a draft while dragging). */
  selectedElements(): BoardElement[] { return this.shown.elements.filter((e) => this.selection.has(e.id)) }
  elementAt(id: string): BoardElement | undefined { return byId(this.shown).get(id) }
  boundsOfElement(id: string): Rect | null { const el = this.elementAt(id); return el ? boundsOf(el, byId(this.shown)) : null }
}
