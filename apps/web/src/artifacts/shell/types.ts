// What the artifact shell and an editor tell each other (plan 3.2). The shell owns everything around the editor; an
// editor never draws a header or a side panel. Types come from `@zorel/client`, never from the contracts.
import type { ArtifactMeta, MenuEntry, SelectionContext } from "@zorel/client"
import type { ComponentType } from "react"
import type * as Y from "yjs"

/** What a participant shows the others (a caret, a cell, an agent working); the shape is the contract's `Awareness`. */
export interface Presence {
  readonly kind: "person" | "agent"
  readonly id: string
  readonly name: string
  readonly hue: number
  readonly cursor?: unknown
  readonly selection?: unknown
  readonly working?: { readonly target: string; readonly action: string; readonly since: number }
}

/** The room's awareness, as the editors need it (W5 backs it with y-protocols). */
export interface RoomAwareness {
  setLocal(state: Presence | null): void
  states(): ReadonlyMap<number, Presence>
  onChange(listener: () => void): () => void
}

/** A live room: the shared document and who is in it. */
export interface LiveRoom {
  readonly doc: Y.Doc
  readonly awareness: RoomAwareness
}

/** An editor asks the shell to open one of its menus at a point; the shell builds the entries from `EditorModule.menus[menu]`. */
export interface MenuRequest {
  readonly x: number
  readonly y: number
  /** A key of `EditorModule.menus` ("cell", "block", "element"...). */
  readonly menu: string
  /** What was under the pointer, in the editor's words (`MenuCtx.target`). */
  readonly target: string
  /** The accessible name of the menu. */
  readonly label: string
  /** The person chose an entry: the editor runs it (the shell closes the menu). */
  onAction(id: string): void
  /** The menu closed, with or without a choice (an editor may give focus back). */
  onClose?(): void
}

export interface EditorProps {
  readonly artifact: ArtifactMeta
  /** null: read-only (a viewer, an old version, no edit access). */
  readonly room: LiveRoom | null
  readonly readOnly: boolean
  /** What "Pedir ao agente" and the chat panel send to the turn. */
  onSelection(ctx: SelectionContext | null): void
  /** Opens a context menu; the shell draws it, so every editor's menus look and behave the same. */
  onMenu(request: MenuRequest): void
}

/** A saved version, as the version drawer hands it to an editor's Diff. */
export interface Snapshot {
  readonly n: number
  readonly bytes: Uint8Array
  readonly contentType: string
}

export interface MenuCtx {
  readonly readOnly: boolean
  /** What was under the pointer, in the editor's own words (a block id, a cell, an element alias). */
  readonly target: string
}

export interface EditorModule {
  Editor: ComponentType<EditorProps>
  /** Context menus by target, as data. */
  menus: Readonly<Record<string, (ctx: MenuCtx) => MenuEntry[]>>
  Diff: ComponentType<{ from: Snapshot; to: Snapshot }>
}
