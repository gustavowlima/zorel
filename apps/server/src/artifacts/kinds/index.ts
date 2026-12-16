// One adapter per editable kind (spec 044 plan 3.1): the live room, the saved versions and the agent tools reach a kind
// only through this table. A new kind is a new file and one entry here; the service and the room are not edited.
// Each stub is replaced by its workstream (doc.ts, sheet.ts, board.ts next to this file) and must pass
// kind-adapter.contract.ts before it is registered.
import type { EditableKind } from "@zorel/contracts/artifacts"
import { boardAdapter } from "./board"
import { docAdapter } from "./doc"
import { sheetAdapter } from "./sheet"
import { tableAdapter } from "./table"
import type { KindAdapter } from "./types"

export * from "./types"

export const KIND_ADAPTERS: Readonly<{ [K in EditableKind]: KindAdapter<K> }> = {
  document: docAdapter,
  sheet: sheetAdapter,
  board: boardAdapter,
  table: tableAdapter
}
