// kind -> lazy editor module (plan 3.2). The shell loads an editable kind's editor here; a new kind is one entry and one
// folder. Editors never import each other. Non-editable kinds open the viewers instead.
import type { EditableKind } from "@zorel/client"
import type { EditorModule } from "../shell/types"

export const EDITORS: Readonly<Record<EditableKind, () => Promise<{ default: EditorModule }>>> = {
  document: () => import("./doc"),
  sheet: () => import("./sheet"),
  board: () => import("./board"),
  table: () => import("./table")
}
