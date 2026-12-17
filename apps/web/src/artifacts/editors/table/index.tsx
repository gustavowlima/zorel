// The table editor module (spec 044, data tables): the shell loads it through EDITORS.table.
import { updateOf } from "@zorel/table-core/yjs"
import * as Y from "yjs"
import { localRoomOf } from "../../shared/local-room"
import type { EditorModule } from "../../shell/types"
import { TableDiff, tableOf } from "./diff"
import { TableEditor } from "./editor"
import { menus } from "./menus"

/** An old version: the saved file holds the table; it goes into a local doc, read-only. */
const roomOfSnapshot = (bytes: Uint8Array) => {
  const table = tableOf(bytes)
  if (!table) return null
  const doc = new Y.Doc()
  Y.applyUpdate(doc, updateOf(table))
  return localRoomOf(doc)
}

const editor: EditorModule = { Editor: TableEditor, menus, Diff: TableDiff, roomOfSnapshot }
export default editor
