// The workbook inside the room's Y.Doc: the layout lives in `@zorel/sheet-core/yjs`, shared with the server adapter. This
// file only fixes the origin of this editor's own writes, so the undo manager tracks them and remote changes never.
import type { Cell, Freeze, Workbook } from "@zorel/sheet-core"
import * as core from "@zorel/sheet-core/yjs"
import type * as Y from "yjs"

export const LOCAL = "sheet-local"
export { cellsOf, isLayoutKey, orderOf, readWorkbook, tabsOf } from "@zorel/sheet-core/yjs"

export const writeWorkbook = (doc: Y.Doc, next: Workbook, origin: unknown = LOCAL) => core.writeWorkbook(doc, next, origin)
export const writeCells = (doc: Y.Doc, tabId: string, entries: ReadonlyArray<readonly [key: string, cell: Cell | null]>) => core.writeCells(doc, tabId, entries, LOCAL)
export const writeWidth = (doc: Y.Doc, tabId: string, colId: string, px: number | null) => core.writeWidth(doc, tabId, colId, px, LOCAL)
export const writeFreeze = (doc: Y.Doc, tabId: string, freeze: Freeze) => core.writeFreeze(doc, tabId, freeze, LOCAL)
