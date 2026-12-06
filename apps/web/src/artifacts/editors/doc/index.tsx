// The document editor module (spec 044, plan 3.2): the shell loads it through EDITORS.document.
import type { EditorModule } from "../../shell/types"
import { DocDiff } from "./diff"
import { DocEditor } from "./doc-editor"
import { menus } from "./menus"

const editor: EditorModule = { Editor: DocEditor, menus, Diff: DocDiff }
export default editor
