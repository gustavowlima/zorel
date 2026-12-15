// One adapter per editable kind (spec 044 plan 3.1): the live room, the saved versions and the agent tools reach a kind
// only through this table. A new kind is a new file and one entry here; the service and the room are not edited.
// Each stub is replaced by its workstream (doc.ts, sheet.ts, board.ts next to this file) and must pass
// kind-adapter.contract.ts before it is registered.
import type { EditableKind } from "@zorel/contracts/artifacts"
import { boardAdapter } from "./board.ts"
import { docAdapter } from "./doc.ts"
import { sheetAdapter } from "./sheet.ts"
import { tableAdapter } from "./table.ts"
import type { KindAdapter } from "./types.ts"

export * from "./types.ts"

export const KIND_ADAPTERS: Readonly<{ [K in EditableKind]: KindAdapter<K> }> = {
  document: docAdapter,
  sheet: sheetAdapter,
  board: boardAdapter,
  table: tableAdapter
}
