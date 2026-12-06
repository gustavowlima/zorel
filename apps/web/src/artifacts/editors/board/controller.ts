// The board's state machine, with no React: it owns the scene read from Yjs, the viewport, the selection, the tool and
// the undo manager, and tells the renderer and the UI what changed. Pointer handling is in input.ts and the tools in
// tools.ts; both only call this. A drag works on a `draft` board shown at once and written to the doc at a throttled
// rate (so others see it move) and exactly once at the end.
import { aliasesOf, type Board, type BoardElement, boundsOf, byId, copyBoard, pasteBoard, SpatialIndex, type Point, type Rect } from "@zorel/board-core"
import type * as Y from "yjs"
import { defaultBox, duplicate, newElement, removeElements, setColor, setText, boxOf } from "./edit-ops"
import { fitSize, isImageFile, uploadImage } from "./images"
import { announce, othersOf } from "./presence"
import { emptyOverlay, type Overlay, type Renderer } from "./renderer"
import { observeBoard, readBoard, restack, undoManagerOf, writeBoard } from "./scene-sync"
import { fit, type Viewport, identity, pan, toWorld, zoomAt } from "./viewport"
import type { LiveRoom } from "../../shell/types"

export type Tool = "select" | "hand" | "note" | "text" | "rect" | "ellipse" | "diamond" | "frame" | "arrow" | "freehand"
export interface Editing { id: string; text: string; /** Screen box of the element, in host pixels. */ box: Rect; align: "center" | "left" }
export interface UiState { tool: Tool; selection: readonly string[]; canUndo: boolean; canRedo: boolean; zoom: number; editing: Editing | null }

export interface Options {
  room: LiveRoom
  readOnly: boolean
  host: HTMLElement
  renderer: Renderer
  onUi(state: UiState): void
  onSelection(ids: readonly string[], board: Board): void
  /** Uploads a picture and says which artifact it became and how big it is (default: the engine's artifact upload). */
  upload?(file: File): Promise<{ id: string; w: number; h: number }>
  /** Something the person should hear about (a refused or failed picture), as a message key. */
  onNotice?(key: "imageRefused" | "imageFailed"): void
  /** The menu asks for a picture: the UI opens its file picker and calls `addImages` with the answer. */
  onPickImage?(at: Point): void
}

const LIVE_MS = 40 // a drag reaches the others about 25 times a second, and once exactly at the end
const TEXTUAL = new Set(["note", "text", "rect", "ellipse", "diamond", "frame"])
const READ_ONLY_TOOLS = new Set<Tool>(["select", "hand"])

export class BoardController {
  board: Board = { background: "default", elements: [] }
  tool: Tool = "select"
  selection = new Set<string>()
  viewport: Viewport = identity()
  private draft: Board | null = null
  private index = new SpatialIndex(this.board)
  private ghost: BoardElement | null = null
  private marquee: Rect | null = null
  private editing: Editing | null = null
  private pointer: Point | null = null
  private liveTimer: ReturnType<typeof setTimeout> | null = null
  private frame = 0
  private fitted = false
  private joined = false
  private pasted = { text: "", count: 0 }
  private uploading = 0
  private readonly undoManager: Y.UndoManager
  private readonly stops: Array<() => void> = []
  readonly doc: Y.Doc

  constructor(private readonly o: Options) {
    this.doc = o.room.doc
    this.undoManager = undoManagerOf(this.doc)
    this.undoManager.on("stack-item-added", () => this.emitUi())
    this.undoManager.on("stack-item-popped", () => this.emitUi())
    this.stops.push(observeBoard(this.doc, () => this.later()), o.room.awareness.onChange(() => this.overlay()))
    this.sync()
  }

  get canEdit(): boolean { return !this.o.readOnly }
  get shown(): Board { return this.draft ?? this.board }
  get size(): { w: number; h: number } { return { w: this.o.host.clientWidth, h: this.o.host.clientHeight } }
  newId = (): string => crypto.randomUUID()

  // ---- state in, state out

  /** One read of the doc per animation frame, however many updates arrived. */
  private later(): void {
    if (!this.frame) this.frame = requestAnimationFrame(() => { this.frame = 0; this.sync() })
  }

  sync(): void {
    this.board = readBoard(this.doc)
    const alive = new Set(this.board.elements.map((e) => e.id))
    const kept = [...this.selection].filter((id) => alive.has(id))
    if (kept.length !== this.selection.size) { this.selection = new Set(kept); this.o.onSelection(kept, this.board) }
    if (!this.fitted && this.board.elements.length) { this.fitted = true; this.fitAll() }
    this.scene()
  }

  private scene(): void {
    this.index = new SpatialIndex(this.shown)
    this.o.renderer.setScene(this.shown, this.index)
    this.overlay()
    this.emitUi()
  }

  private overlay(): void {
    const sel = this.selection
    const one = sel.size === 1 ? this.shown.elements.find((e) => sel.has(e.id)) : undefined
    const others = othersOf(this.o.room, this.shown)
    const overlay: Overlay = {
      ...emptyOverlay(), selection: sel, marquee: this.marquee, ghost: this.ghost, working: others.working, cursors: others.cursors,
      handles: this.canEdit && one && !["arrow", "freehand"].includes(one.type) ? { x: one.x, y: one.y, w: one.w, h: one.h } : null
    }
    this.o.renderer.setOverlay(overlay)
  }

  private emitUi(): void {
    this.o.onUi({ tool: this.tool, selection: [...this.selection], canUndo: this.undoManager.canUndo(), canRedo: this.undoManager.canRedo(), zoom: this.viewport.zoom, editing: this.editing && this.editingBox(this.editing) })
  }

  private editingBox(e: Editing): Editing {
    const el = this.shown.elements.find((x) => x.id === e.id)
    if (!el) return e
    const z = this.viewport.zoom
    return { ...e, box: { x: el.x * z + this.viewport.panX, y: el.y * z + this.viewport.panY, w: el.w * z, h: el.h * z } }
  }

  // ---- viewport

  private setViewport(v: Viewport): void {
    this.viewport = v
    this.o.renderer.setViewport(v)
    this.emitUi()
  }
  panBy(dx: number, dy: number): void { this.setViewport(pan(this.viewport, dx, dy)) }
  zoomBy(factor: number, at: Point = { x: this.size.w / 2, y: this.size.h / 2 }): void { this.setViewport(zoomAt(this.viewport, factor, at)) }
  fitAll(): void {
    const all = boxOf(this.board, new Set(this.board.elements.map((e) => e.id)))
    this.setViewport(fit(all, this.size.w, this.size.h))
  }
  world(screen: Point): Point { return toWorld(this.viewport, screen) }

  // ---- tools and selection

  setTool(tool: Tool): void {
    if (this.o.readOnly && !READ_ONLY_TOOLS.has(tool)) return
    this.tool = tool
    this.emitUi()
  }

  select(ids: Iterable<string>): void {
    this.selection = new Set(ids)
    this.overlay()
    this.emitUi()
    this.o.onSelection([...this.selection], this.shown)
    announce(this.o.room, this.pointer, [...this.selection])
  }

  hit(p: Point): string | null { return this.index.hit(p, 6 / this.viewport.zoom) }
  boxOfSelection(): Rect | null { return boxOf(this.shown, this.selection) }
  marqueeIds(r: Rect): string[] { return this.index.marquee(r, "inside") }

  setGhost(g: BoardElement | null): void { this.ghost = g; this.overlay() }
  setMarquee(r: Rect | null): void { this.marquee = r; this.overlay() }
  setPointer(p: Point | null): void { this.pointer = p; announce(this.o.room, p, [...this.selection]) }

  // ---- writes

  /** Shows `next` at once and sends it to the others at a throttled rate. */
  setDraft(next: Board): void {
    this.draft = next
    this.scene()
    if (!this.liveTimer) this.liveTimer = setTimeout(() => { this.liveTimer = null; if (this.draft) this.write(this.draft) }, LIVE_MS)
  }

  commitDraft(): void {
    if (this.liveTimer) clearTimeout(this.liveTimer)
    this.liveTimer = null
    const d = this.draft
    this.draft = null
    if (d) this.commit(d)
    this.undoManager.stopCapturing()
  }

  private write(next: Board): void {
    if (!this.canEdit) return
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

  create(el: BoardElement): void {
    this.commit({ ...this.board, elements: [...this.board.elements, el] }, TEXTUAL.has(el.type))
    this.tool = el.type === "freehand" ? "freehand" : "select"
    this.select([el.id])
    if (TEXTUAL.has(el.type)) this.beginEdit(el.id)
  }

  // ---- text editing

  beginEdit(id: string): void {
    const el = this.board.elements.find((e) => e.id === id)
    if (!el || !this.canEdit || !TEXTUAL.has(el.type)) return
    this.editing = this.editingBox({ id, text: el.text, box: { x: 0, y: 0, w: 0, h: 0 }, align: el.type === "text" || el.type === "frame" ? "left" : "center" })
    this.emitUi()
  }

  /** Ends the edit with the typed text (Escape keeps it too). A free text left empty is removed. */
  endEdit(text: string): void {
    const e = this.editing
    this.editing = null
    const el = e && this.board.elements.find((x) => x.id === e.id)
    if (e && el) {
      if (el.type === "text" && !text.trim()) this.commit(removeElements(this.board, new Set([e.id])))
      else if (text !== e.text) this.commit(setText(this.board, e.id, text))
    }
    if (this.joined) { this.joined = false; this.undoManager.stopCapturing() }
    this.emitUi()
  }

  // ---- actions on the selection (the keyboard and the menus run these)

  undo(): void { this.undoManager.undo() }
  redo(): void { this.undoManager.redo() }
  removeSelection(): void {
    if (this.canEdit && this.selection.size) { this.commit(removeElements(this.board, this.selection)); this.select([]) }
  }
  duplicateSelection(): void {
    if (!this.canEdit || !this.selection.size) return
    const d = duplicate(this.board, this.selection, this.newId)
    this.commit(d.board)
    this.select(d.ids)
  }
  colorSelection(color: string): void { if (this.canEdit) this.commit(setColor(this.board, this.selection, color)) }
  restackSelection(where: "front" | "back"): void { if (this.canEdit) { restack(this.doc, this.board.elements.filter((e) => this.selection.has(e.id)).map((e) => e.id), where); this.undoManager.stopCapturing() } }
  nudge(dx: number, dy: number): void {
    if (!this.canEdit || !this.selection.size) return
    const moved = new Set(this.selection)
    this.commit({ ...this.board, elements: this.board.elements.map((e) => (moved.has(e.id) && e.type !== "arrow" ? { ...e, x: e.x + dx, y: e.y + dy } : e)) })
  }
  selectAll(): void { this.select(this.board.elements.map((e) => e.id)) }
  editSelection(): void { const [id] = [...this.selection]; if (id && this.selection.size === 1) this.beginEdit(id) }

  // ---- clipboard (the `zorel-board` JSON, so it works within a board and between two) and pictures

  /** The text for the clipboard: the selection as `zorel-board` JSON; null when nothing is selected. */
  copyText(): string | null { return this.selection.size ? copyBoard(this.board, this.selection) : null }

  /** Copy for a cut: the text, and the selection is removed. */
  cutText(): string | null {
    const text = this.canEdit ? this.copyText() : null
    if (text) this.removeSelection()
    return text
  }

  /**
   * Adds the elements a clipboard text holds, selected, on top: centred on the pointer when it is over the board, else a
   * step down and right; pasting the same text again steps further. False when the text is not a board's (the caller
   * may then try something else, like a picture).
   */
  pasteText(text: string): boolean {
    if (!this.canEdit) return false
    const again = this.pasted.text === text
    this.pasted = { text, count: again ? this.pasted.count + 1 : 0 }
    const step = 24 * this.pasted.count
    const at = this.pointer ? { center: { x: this.pointer.x + step, y: this.pointer.y + step } } : { offset: 24 + step }
    const out = pasteBoard(this.board, text, this.newId, at)
    if (!out) return false
    this.commit(out.board)
    this.select(out.ids)
    return true
  }

  /** Puts each picture on the board: a box with the picture's own proportions while it uploads, then the picture. */
  async addImages(files: Iterable<File>, at: Point | null = this.pointer ?? this.world({ x: this.size.w / 2, y: this.size.h / 2 })): Promise<void> {
    if (!this.canEdit) return
    const upload = this.o.upload ?? uploadImage
    let point = at ?? { x: 0, y: 0 }
    for (const file of files) {
      if (!isImageFile(file)) { this.o.onNotice?.("imageRefused"); continue }
      const id = this.newId()
      const box = defaultBox("image", point)
      this.setGhost({ ...newElement("image", box, id, file.name) })
      this.uploading++
      try {
        const got = await upload(file)
        const size = fitSize(got.w, got.h)
        const r = { x: point.x - size.w / 2, y: point.y - size.h / 2, ...size }
        this.setGhost(null)
        this.commit({ ...this.board, elements: [...this.board.elements, { ...newElement("image", r, id, file.name), artifactId: got.id }] })
        this.select([id])
      } catch (e) {
        console.error("board image upload:", e)
        this.setGhost(null)
        this.o.onNotice?.("imageFailed")
      } finally {
        this.uploading--
      }
      point = { x: point.x + 24, y: point.y + 24 }
    }
  }

  get busy(): boolean { return this.uploading > 0 }
  pickImage(at: Point): void { this.o.onPickImage?.(at) }

  /** The aliases an agent would use for the selection (what "Pedir ao agente" sends). */
  aliasesOfSelection(): string[] {
    const map = aliasesOf(this.board)
    return [...this.selection].flatMap((id) => map.toAlias.get(id) ?? [])
  }

  elementAt(id: string): BoardElement | undefined { return byId(this.shown).get(id) }
  boundsOfElement(id: string): Rect | null { const el = this.elementAt(id); return el ? boundsOf(el, byId(this.shown)) : null }

  destroy(): void {
    cancelAnimationFrame(this.frame)
    if (this.liveTimer) clearTimeout(this.liveTimer)
    for (const stop of this.stops) stop()
    this.undoManager.destroy()
    announce(this.o.room, null, [])
  }
}
