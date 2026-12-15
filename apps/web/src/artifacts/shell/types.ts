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

/** What the shell knows about the artifact that an editor may write into the text (a snapshot, never a live field). */
export interface ArtifactFacts {
  readonly creator?: string | undefined
  readonly lastEditor?: string | undefined
  readonly createdAt?: number | undefined
  readonly updatedAt?: number | undefined
}

/** Where a deep link (`#/artifacts/<id>?item=...`) points inside the artifact; each editor reads the fields it knows and ignores the rest. */
export interface EditorFocus {
  readonly page?: string | undefined
  readonly block?: string | undefined
  readonly section?: string | undefined
  readonly frame?: string | undefined
  readonly item?: string | undefined
}

export interface EditorProps {
  readonly artifact: ArtifactMeta
  /** null: read-only (a viewer, an old version, no edit access). */
  readonly room: LiveRoom | null
  readonly readOnly: boolean
  /** What "Pedir ao agente" and the chat panel send to the turn. */
  onSelection(ctx: SelectionContext | null): void
  /** The editor offers undo and redo to the shell (null: none, e.g. read-only). */
  /** The person chose "ask the agent" in an editor's own control (a floating bar): the shell opens the Conversa panel. */
  onAsk?: ((mode: "open" | "toggle") => void) | undefined
  /** The Conversa panel is open (the "Pedir ao agente" buttons show pressed). */
  readonly chatOpen?: boolean | undefined
  /** Creator, last editor and dates, for the editors that insert them as text (the document's "/" menu). */
  readonly facts?: ArtifactFacts | undefined
  /** Opens a context menu; the shell draws it, so every editor's menus look and behave the same. */
  onMenu(request: MenuRequest): void
  /** Where the route asked to land on arrival (board: `item`/`frame`; doc: hook point for `page`/`block`/`section`). */
  readonly focus?: EditorFocus | undefined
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
  /** An old version's saved bytes as a local room, so the shell shows it in this same editor, read-only; null when the bytes are not readable. Absent: the viewers show it. */
  roomOfSnapshot?: (bytes: Uint8Array) => LiveRoom | null
}
