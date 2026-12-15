// What the comments UI asks of an editor, per anchor kind (comments.md section 4): one dictionary, `ANCHOR_UI[kind]`, never a
// chain on the kind. An editor registers a `CommentHandle` with the shell (`useCommentsHost().register`); the kind's entry here
// says how the panel reads that handle. A kind without an entry has no anchors yet: its threads list read-only and a new
// comment can only be written without an anchor target (it is not created at all in phase 1: the composer needs an anchor).
//
// To add a kind (the board does): export an `AnchorUi` from your own folder and add ONE line to `ANCHOR_UI` below
// (`board: boardAnchorUi`) plus its import. Nothing else in this folder branches on the kind.
import type { Anchor, Thread } from "@zorel/client"
import { boardAnchorUi } from "../editors/board/comment-anchor-ui"
import { sheetAnchorUi } from "../editors/sheet/comment-anchor-ui"
import { tableAnchorUi } from "../editors/table/comment-anchor-ui"
import { m } from "./messages"

export type AnchorKind = Anchor["kind"]

/** What an editor gives the comments UI. Every member is optional: an editor offers what it can. */
export interface CommentHandle {
  /** The anchor of what the person has selected now (text range, element...), or null when nothing can be commented on. */
  selection?(): Anchor | null
  /** Move the view to the thread's target and select it. Returns false when the target cannot be found (the panel then shows it as orphaned). */
  locate?(thread: Thread): boolean
  /** The target exists but the view hides it (a table filter): the panel says so; `reveal` lifts what hides it, when the person may. */
  hidden?(thread: Thread): { readonly reveal?: () => void } | undefined
  /** The place of an anchor in the content, for "sort by position" (smaller = earlier); undefined when it cannot be found. */
  rank?(anchor: Anchor): number | undefined
  /** Where the anchor is now in words ("B4"), when the kind's place moves with the content; undefined when it is gone. */
  place?(anchor: Anchor): string | undefined
  /** Give focus back to the content (after the composer closes). */
  focus?(): void
}

export interface AnchorUi {
  /** What this kind's threads point at, as a short noun ("Text", "Element"). */
  label(): string
  /** The text to show for an orphaned thread when the anchor holds a quote. */
  quote(anchor: Anchor, handle?: CommentHandle | null): string | undefined
  /** The anchor of the current selection, read through the editor's handle. */
  current(handle: CommentHandle | null): Anchor | null
  /** Take the view to the thread. False: nothing to go to. */
  locate(handle: CommentHandle | null, thread: Thread): boolean
  /** Position of the thread in the content (see `CommentHandle.rank`). */
  rank(handle: CommentHandle | null, anchor: Anchor): number | undefined
}

const documentUi: AnchorUi = {
  label: () => m("anchorText"),
  quote: (anchor) => (anchor.kind === "document" ? anchor.quote : undefined),
  current: (handle) => handle?.selection?.() ?? null,
  locate: (handle, thread) => handle?.locate?.(thread) ?? false,
  rank: (handle, anchor) => handle?.rank?.(anchor)
}

export const ANCHOR_UI: Readonly<Partial<Record<AnchorKind, AnchorUi>>> = {
  document: documentUi,
  board: boardAnchorUi,
  sheet: sheetAnchorUi,
  table: tableAnchorUi
}

/** The kind's entry, or undefined for a kind that has no anchors yet. */
export const anchorUi = (kind: string): AnchorUi | undefined => (Object.hasOwn(ANCHOR_UI, kind) ? ANCHOR_UI[kind as AnchorKind] : undefined)
