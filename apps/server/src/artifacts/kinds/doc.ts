// The document adapter (spec 044, plan 3.1): the live state is a ProseMirror tree in a Yjs XML fragment (what the Tiptap
// editor binds to); a saved version is canonical Markdown; agents read an outline and write through doc-core's ops.
import { getSchema } from "@tiptap/core"
import { prosemirrorJSONToYXmlFragment, yXmlFragmentToProseMirrorRootNode } from "@tiptap/y-tiptap"
import type { DocOp } from "@zorel/contracts/doc"
import { applyOps, createExtensions, fromTree, outline, parse, type PMNode, toTree, write } from "@zorel/doc-core"
import { Effect } from "effect"
import * as Y from "yjs"
import { type Applied, type KindAdapter, OpError } from "./types.ts"

/** The fragment the editor binds to (Collaboration's default field). The web editor uses the same name. */
export const DOC_FIELD = "default"

const schema = getSchema(createExtensions(undefined, { rich: true }))
const EMPTY: PMNode = { type: "doc", content: [{ type: "paragraph" }] }

const treeOf = (doc: Y.Doc): PMNode => yXmlFragmentToProseMirrorRootNode(doc.getXmlFragment(DOC_FIELD), schema).toJSON() as PMNode
const markdownOf = (doc: Y.Doc): string => write(fromTree(treeOf(doc)))

export const docAdapter: KindAdapter<"document"> = {
  kind: "document",
  empty() {
    const doc = new Y.Doc()
    prosemirrorJSONToYXmlFragment(schema, EMPTY, doc.getXmlFragment(DOC_FIELD))
    return Y.encodeStateAsUpdate(doc)
  },
  toSnapshot: (doc) => ({ bytes: new TextEncoder().encode(markdownOf(doc)), contentType: "text/markdown" }),
  outline: (doc, query) => outline(treeOf(doc), query),
  fromSnapshot: (doc, bytes, who) =>
    Effect.try({
      try: () => void doc.transact(() => prosemirrorJSONToYXmlFragment(schema, toTree(parse(new TextDecoder().decode(bytes), { rich: true }), true), doc.getXmlFragment(DOC_FIELD)), who),
      catch: () => new OpError("The saved version could not be read.")
    }),
  apply(doc, ops: ReadonlyArray<DocOp>, who) {
    return Effect.suspend((): Effect.Effect<Applied, OpError> => {
      const before = treeOf(doc)
      const result = applyOps(before, ops)
      if (!result.ok) return Effect.fail(new OpError(result.error, outline(before)))
      // The fragment is updated as a diff (the unchanged blocks stay), so carets in other clients keep their place.
      doc.transact(() => prosemirrorJSONToYXmlFragment(schema, result.doc, doc.getXmlFragment(DOC_FIELD)), who)
      // ponytail: the saved version number is stamped by the room that cuts versions (W5); the adapter does not know it.
      return Effect.succeed({ version: 0, summary: result.summary })
    })
  }
}
