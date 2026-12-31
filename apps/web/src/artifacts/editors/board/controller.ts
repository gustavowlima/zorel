// The board's state machine, with no React: it owns the scene read from Yjs, the viewport, the selection, the tool and
// the undo manager, and tells the renderer and the UI what changed. Pointer handling is in input.ts and the tools in
// tools.ts; both only call this. A drag works on a `draft` board shown at once and written to the doc at a throttled
// rate (so others see it move) and exactly once at the end. The scene/viewport/pins base is in controller-core.ts.
import { aliasesOf, alignBoard, type Board, type BoardElement, boundsOf, byId, copyBoard, isLocked, routeBoard, type ElementStyle, type LockMode, pasteBoard, resolveStyle, type ShapeKind, SpatialIndex, type Point, type Rect, type StackMove, type StylePatch, type TextAlign } from "@zorel/board-core"
import { restack as restackDoc } from "@zorel/board-core/yjs"
import type * as Y from "yjs"
import type { ConnectorDrop } from "./connector-drag"
import { type Anchor, type Grab, grabOf, plusBoxOf } from "./connector-handles"
import { defaultBox, duplicate, propsOn, editElements, type ElementProps, groupElements, newElement, PROP_KEYS, removeElements, setColor, setText, boxOf, ungroupElements, unlockAll } from "./edit-ops"
import { frameTab, tabReach, onTab } from "./frame-tab"
import { saveBlob, selectionSvg, svgToPng, writeClipboard } from "./export-image"
import { fitSize, imageFile, isImageFile, uploadImage } from "./images"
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
import { BoardCore } from "./controller-core"
import { EDITABLE, TEXTUAL, type Editing, type Options, type Tool, type UiState } from "./controller-types"

export type { Editing, Options, Tool, UiState }

export class BoardController extends BoardCore {
  /** Shows or hides the author line on the selected notes (everyone gets the current person's name), and remembers the choice for the next notes. */
  toggleAuthor(): void {
    const notes = this.selectedElements().filter((e) => e.type === "note")
    const name = this.authorName()
    if (!notes.length || !name) return
    const show = !notes.every((e) => e.author)
    this.edit({ author: show ? name : undefined })
    this.setPrefs("note", { showAuthor: show })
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
    if (!el || !this.canEdit || !EDITABLE.has(el.type) || isLocked(el, this.board)) return
    this.placement = null
    this.editing = this.editingBox({ id, text: el.text, type: el.type, color: el.style.color, box: { x: 0, y: 0, w: 0, h: 0 }, align: resolveStyle(el).textAlign, style: el.style, ...(el.author ? { author: el.author } : {}) })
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
  /** What Delete removes: the selected elements, else the open comment. */
  removeChosen(): void {
    if (this.selection.size) this.removeSelection()
    else if (this.activePin) this.o.onDeletePin?.(this.activePin)
  }
  removeSelection(): void {
    const ids = new Set(this.selectedElements().filter((e) => !isLocked(e, this.board)).map((e) => e.id))
    if (this.canEdit && ids.size) { this.commit(removeElements(this.board, ids)); this.select([...this.selection].filter((id) => !ids.has(id))) }
  }
  duplicateSelection(): void {
    if (!this.canEdit || !this.selection.size) return
    const d = duplicate(this.board, this.selection, this.newId)
    this.commit(d.board)
    this.select(d.ids)
  }
  colorSelection(color: string): void { if (this.canEdit) this.commit(setColor(this.board, this.selection, color)) }
  restackSelection(where: StackMove): void { if (this.canEdit) { restackDoc(this.doc, this.board.elements.filter((e) => this.selection.has(e.id)).map((e) => e.id), where, LOCAL); this.undoManager.stopCapturing() } }
  /** One change of style and props for the selection: one undo step. Fields an element does not honour are skipped. */
  edit(patch: StylePatch & ElementProps): void {
    if (!this.canEdit || !this.selection.size) return
    const style: Record<string, unknown> = {}, props: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(patch)) (PROP_KEYS.includes(k as never) ? props : style)[k] = v
    this.commit(editElements(this.board, this.selection, style as StylePatch, props as ElementProps))
  }
  /** Bold on, or back to regular when every selected element is already bold. */
  toggleBold(): void {
    const els = this.selectedElements()
    if (els.length) this.edit({ weight: els.every((e) => resolveStyle(e).weight === "bold") ? "regular" : "bold" })
  }
  /** Back to the automatic route: drops the manual corners of the selected connectors. One undo step; nothing when none has any. */
  resetRoute(): void {
    const ids = new Set(this.selectedElements().filter((e) => e.via && !isLocked(e, this.board)).map((e) => e.id))
    if (!this.canEdit || !ids.size) return
    this.commit({ ...this.board, elements: this.board.elements.map((e) => { if (!ids.has(e.id)) return e; const next = { ...e }; delete next.via; return next }) })
  }
  lockSelection(mode: LockMode | undefined): void { this.edit({ locked: mode }) }
  unlockAll(): void { if (this.canEdit) this.commit(unlockAll(this.board)) }
  groupSelection(): void { if (this.canEdit) this.commit(groupElements(this.board, this.selection, this.newId)) }
  ungroupSelection(): void { if (this.canEdit) this.commit(ungroupElements(this.board, this.selection)) }
  alignSelection(layout: string): void { if (this.canEdit) this.commit(alignBoard(this.board, this.selection, layout)) }
  nudge(dx: number, dy: number): void {
    if (!this.canEdit || !this.selection.size) return
    const moved = new Set(this.selectedElements().filter((e) => !isLocked(e, this.board)).map((e) => e.id))
    if (moved.size) this.commit({ ...this.board, elements: this.board.elements.map((e) => (moved.has(e.id) && e.type !== "arrow" ? { ...e, x: e.x + dx, y: e.y + dy } : e)) })
  }
  selectAll(): void { this.select(this.board.elements.map((e) => e.id)) }
  editSelection(): void { const [id] = [...this.selection]; if (id && this.selection.size === 1) this.activate(id) } // an embed opens its source, the rest edit text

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
    if (!out) { const ref = refOfLink(text); return !!ref && this.addEmbed(ref) } // a pasted artifact link becomes an embed
    return this.addPasted(out)
  }

  /** Replaces the selection with the elements a clipboard text holds, centred where the selection was; one undo step. */
  pasteReplace(text: string): boolean {
    const box = this.canEdit && this.selection.size ? boxOf(this.board, this.selection) : null
    if (!box) return this.pasteText(text)
    const out = pasteBoard(removeElements(this.board, this.selection), text, this.newId, { center: { x: box.x + box.w / 2, y: box.y + box.h / 2 } })
    if (!out) return false
    return this.addPasted(out)
  }

  private addPasted(out: { board: Board; ids: string[] }): boolean {
    const had = new Set(this.board.elements.map((e) => e.artifactId))
    const first = !this.board.elements.length
    this.commit(out.board)
    this.select(out.ids)
    if (first) this.fitAll() // a whole board pasted in an empty one is seen whole
    const pasted = new Set(out.ids)
    void this.adoptImages(new Set(out.board.elements.flatMap((e) => (pasted.has(e.id) && e.artifactId && !had.has(e.artifactId) ? [e.artifactId] : []))))
    return true
  }

  /**
   * Pictures pasted from another board belong to that one: they would go when it is deleted, and stay hidden from people who only
   * see this one. Each is sent again as this board's own; until then (or when that fails) the element shows the first one.
   */
  private async adoptImages(from: ReadonlySet<string>): Promise<void> {
    const upload = this.o.upload ?? ((file: File) => uploadImage(file, this.o.artifactId))
    for (const old of from) {
      this.uploading++
      try {
        const { id } = await upload(await (this.o.readImage ?? imageFile)(old))
        const now = readBoard(this.doc)
        // Not this person's undo step: undoing the paste takes the picture with it.
        writeBoard(this.doc, now, { ...now, elements: now.elements.map((e) => (e.artifactId === old ? { ...e, artifactId: id } : e)) }, "adopt")
      } catch (e) {
        console.error("board image copy:", e)
        this.o.onNotice?.("imageFailed")
      } finally {
        this.uploading--
      }
    }
  }

  /** The selection as a PNG on the clipboard. */
  async copyPng(): Promise<void> {
    const svg = selectionSvg(this.board, this.selection)
    if (!svg) return
    await navigator.clipboard.write([new ClipboardItem({ "image/png": svgToPng(svg) })])
  }
  /** The selection as a downloaded file. */
  async exportSelection(format: "png" | "svg"): Promise<void> {
    const svg = selectionSvg(this.board, this.selection)
    if (!svg) return
    saveBlob(format === "svg" ? new Blob([svg], { type: "image/svg+xml" }) : await svgToPng(svg, 3), `board-selection.${format}`)
  }
  /** The link to the (first) selected element, on the clipboard. */
  copyLink(): void {
    const [id] = [...this.selection]
    writeClipboard(id ? (this.o.itemLink?.(id) ?? null) : null)
  }

  /** Where something added without a place lands: under the pointer, else the middle of the view. */
  private dropPoint(): Point { return this.pointer ?? this.world({ x: this.size.w / 2, y: this.size.h / 2 }) }

  /** Puts each picture on the board: a box with the picture's own proportions while it uploads, then the picture. */
  async addImages(files: Iterable<File>, at: Point = this.dropPoint()): Promise<void> {
    if (!this.canEdit) return
    const upload = this.o.upload ?? ((file: File) => uploadImage(file, this.o.artifactId))
    let point = at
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

  // ---- embeds (references to other artifacts)

  pickEmbed(at: Point): void { this.o.onPickEmbed?.(at) }

  /** Puts an embed card of `ref` on the board, selected; false when it cannot (read-only, or the board itself). */
  addEmbed(ref: ArtifactRef, at: Point = this.dropPoint()): boolean {
    if (!this.canEdit || (!ref.origin && ref.artifact === this.o.artifactId)) return false
    const id = this.newId()
    this.commit({ ...this.board, elements: [...this.board.elements, { ...newElement("embed", defaultBox("embed", at), id), ref }] })
    this.select([id])
    return true
  }

  private embeds(): BoardElement[] { return this.selectedElements().filter((e) => e.type === "embed" && e.ref) }

  /** Opens the source of the embed `id` (default: the first selected one). Works on a read-only board. */
  openSource(id?: string): void {
    const el = id ? this.elementAt(id) : this.embeds()[0]
    if (el?.type !== "embed" || !el.ref) return
    if (this.o.openRef) this.o.openRef(el.ref)
    else location.hash = `#${routeOfRef(el.ref)}`
  }

  /** Asks the sources of the selected embeds again now (they follow them on their own; this is the manual way). */
  refreshEmbeds(): void {
    for (const e of this.embeds()) this.o.renderer.refreshEmbed?.(e.ref!)
  }

  /** The link to the selected embed's source, on the clipboard. */
  copyEmbedLink(): void {
    const ref = this.embeds()[0]?.ref
    writeClipboard(ref ? linkOfRef(ref) : null)
  }

  /** Removes the selected embeds. Nothing of the source stays on the board (the element held only its address). */
  unlinkSelection(): void {
    const ids = new Set(this.embeds().map((e) => e.id))
    if (this.canEdit && ids.size) { this.commit(removeElements(this.board, ids)); this.select([]) }
  }

  /** A double click: an embed opens its source, a textual element starts editing. */
  activate(id: string): void {
    if (this.elementAt(id)?.type === "embed") this.openSource(id)
    else this.beginEdit(id)
  }

  get busy(): boolean { return this.uploading > 0 }
  pickImage(at: Point): void { this.o.onPickImage?.(at) }
  connectorDrop(drop: ConnectorDrop): void { this.o.onConnectorDrop?.(drop) }

  /** Creates a shape of `kind` at a connector drop (its facing side meets the release point) and glues the connector's free end to it: one commit. */
  completeDrop(drop: ConnectorDrop, kind: ShapeKind): void {
    const link = this.canEdit ? this.elementAt(drop.connectorId) : undefined
    if (!link || link.type !== "arrow") return
    const { at, side } = drop
    const { w, h } = defaultBox("rect", at)
    const box = { x: side === "left" ? at.x : side === "right" ? at.x - w : at.x - w / 2, y: side === "top" ? at.y : side === "bottom" ? at.y - h : at.y - h / 2, w, h }
    const id = this.newId()
    const item = propsOn(this.styled(newElement("rect", box, id)), { shape: kind })
    this.commit({ ...this.board, elements: [...this.board.elements.map((e) => (e.id === link.id ? { ...e, to: { shape: id, side } } : e)), item] })
    this.select([link.id])
  }

  /** The aliases an agent would use for the selection (what "Pedir ao agente" sends). */
  aliasesOfSelection(): string[] {
    const map = aliasesOf(this.board)
    return [...this.selection].flatMap((id) => map.toAlias.get(id) ?? [])
  }

  destroy(): void {
    cancelAnimationFrame(this.frame)
    cancelAnimationFrame(this.uiFrame)
    if (this.liveTimer) clearTimeout(this.liveTimer)
    for (const stop of this.stops) stop()
    this.undoManager.destroy()
    announce(this.o.room, null, [])
  }
}
