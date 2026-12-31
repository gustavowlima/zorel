// Making a data table for a document: a new `table` artifact owned by it (the server gives it the document's sharing), then the
// block that shows it inline. The title is "<document> · table", numbered from the second one; a document still called what it was
// made with gives its first line (the server's excerpt may not have caught up yet, so the editor's own text is asked).
import type { Editor } from "@tiptap/core"
import type { ArtifactMeta } from "@zorel/client"
import { engine } from "../../../../engine"
import { shownOf } from "../../../shared/shown-title"
import { m } from "./messages"

/** "Plano · planilha", "Plano · planilha 2": `existing` = how many inline sheets the document already shows. */
export const tableTitle = (doc: string, existing: number): string => `${doc} · ${m("suffix")}${existing > 0 ? ` ${existing + 1}` : ""}`.slice(0, 200)

/** How many inline sheet blocks the editor holds. */
export const dataTablesIn = (editor: Editor): number => {
  let n = 0
  editor.state.doc.descendants((node) => void (node.type.name === "dataTable" && n++))
  return n
}

export const dataTableBlock = (artifact: string) => ({ type: "dataTable", attrs: { ref: { artifact } } })

/** Creates the sheet and puts its block at the caret (with a paragraph after it, so the caret has somewhere to go). */
export async function insertDataTable(editor: Editor, doc: ArtifactMeta): Promise<ArtifactMeta> {
  const made = await engine.artifacts.create({ kind: "sheet", title: tableTitle(shownOf({ ...doc, excerpt: editor.getText({ blockSeparator: "\n" }) }), dataTablesIn(editor)), parentId: doc.id })
  editor.chain().focus().insertContent([dataTableBlock(made.id), { type: "paragraph" }]).run()
  return made
}
