// The sheet editor module (spec 044, plan 3.2): the shell loads it through EDITORS.sheet.
import type { EditorModule } from "../../shell/types"
import { SheetDiff } from "./diff"
import { SheetEditor } from "./editor"
import { menus } from "./menus"

const editor: EditorModule = { Editor: SheetEditor, menus, Diff: SheetDiff }
export default editor
