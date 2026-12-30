// The sheet editor module (spec 044, plan 3.2): the shell loads it through EDITORS.sheet.
import { workbookOfFile } from "@zorel/sheet-core"
import { updateOf } from "@zorel/sheet-core/yjs"
import * as Y from "yjs"
import { localRoomOf } from "../../shared/local-room"
import type { EditorModule } from "../../shell/types"
import { SheetDiff } from "./diff"
import { SheetEditor } from "./editor"
import { menus } from "./menus"

/** An old version: the saved file holds the workbook itself; it goes into a local doc. */
const roomOfSnapshot = (bytes: Uint8Array) => {
  const workbook = workbookOfFile(new TextDecoder().decode(bytes))
  if (!workbook) return null
  const doc = new Y.Doc()
  Y.applyUpdate(doc, updateOf(workbook))
  return localRoomOf(doc)
}

const editor: EditorModule = { Editor: SheetEditor, menus, Diff: SheetDiff, roomOfSnapshot }
export default editor
