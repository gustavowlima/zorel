// The document adapter (spec 044, plan 3.1): the live state is a ProseMirror tree in a Yjs XML fragment (what the Tiptap
// editor binds to); a saved version is canonical Markdown; agents read an outline and write through doc-core's ops.
import { getSchema } from "@tiptap/core"
import { prosemirrorJSONToYXmlFragment, yXmlFragmentToProseMirrorRootNode } from "@tiptap/y-tiptap"
import type { DocOp } from "@zorel/contracts/doc"
import { applyDocOps, createExtensions, decodeDoc, type DocModel, encodeDoc, ensurePages, EMPTY_TREE, fieldOf, newModel, outline, type PMNode, readPages, writePages } from "@zorel/doc-core"
import type { ArtifactRef } from "@zorel/contracts/refs"
import { Effect } from "effect"
import * as Y from "yjs"
import { treeRefs } from "../refs/refs-index.ts"
import { validateAnchor } from "@zorel/comment-core"
import { type Applied, type KindAdapter, OpError } from "./types.ts"

/** The fragment of the first page (Collaboration's default field). The web editor uses the same name; other pages use `fieldOf(id)`. */
export const DOC_FIELD = "default"

const schema = getSchema(createExtensions(undefined, { rich: true }))

const treeOf = (doc: Y.Doc, id: string): PMNode => yXmlFragmentToProseMirrorRootNode(doc.getXmlFragment(fieldOf(id)), schema).toJSON() as PMNode

/** The whole document as plain data: its pages in order, each with its tree. */
const modelOf = (doc: Y.Doc): DocModel => ({ pages: readPages(doc).map((page) => ({ ...page, tree: treeOf(doc, page.id) })) })

/** The references the live document holds, in page order (for the agent's outline). */
export const docRefs = (doc: Y.Doc, node: "embed" | "dataTable" = "embed"): ArtifactRef[] => modelOf(doc).pages.flatMap((page) => treeRefs(page.tree, new Set([node])))

const same = (a: PMNode, b: PMNode) => JSON.stringify(a) === JSON.stringify(b)

/** Writes a model into the live document as one transaction: the page list, and each changed page's tree as a diff (untouched blocks keep their identity, so carets stay). */
function writeModel(doc: Y.Doc, model: DocModel, who: unknown): void {
  const before = new Map(modelOf(doc).pages.map((page) => [page.id, page.tree]))
  doc.transact(() => {
    writePages(doc, model.pages.map(({ id, title, parent }) => ({ id, title, ...(parent ? { parent } : {}) })))
    for (const page of model.pages) {
      const old = before.get(page.id)
      if (!old || !same(old, page.tree)) prosemirrorJSONToYXmlFragment(schema, page.tree, doc.getXmlFragment(fieldOf(page.id)))
    }
  }, who)
}

const pageLines = (model: DocModel, shown: string): string =>
  ["Pages:", ...model.pages.map((page) => `${page.id === shown ? "*" : " "} ${page.id} ${page.title ? `"${page.title}"` : "(no title)"}`)].join("\n")

export const docAdapter: KindAdapter<"document"> = {
  kind: "document",
  validateAnchor: (anchor) => validateAnchor("document", anchor),
  empty() {
    const doc = new Y.Doc()
    ensurePages(doc)
    prosemirrorJSONToYXmlFragment(schema, EMPTY_TREE, doc.getXmlFragment(DOC_FIELD))
    return Y.encodeStateAsUpdate(doc)
  },
  toSnapshot: (doc) => {
    const saved = encodeDoc(modelOf(doc))
    return { bytes: new TextEncoder().encode(saved.text), contentType: saved.contentType }
  },
  // One page: the outline as it always was. Several: the page list first, then the outline (or one section) of the page asked for.
  outline(doc, query) {
    const model = modelOf(doc)
    const page = model.pages.find((each) => each.id === (query.page ?? model.pages[0]!.id))
    if (!page) throw new Error(`No page "${query.page}". Pages: ${model.pages.map((each) => each.id).join(", ")}`)
    const body = outline(page.tree, query)
    return model.pages.length === 1 && !query.page ? body : `${pageLines(model, page.id)}\n\n${query.section ? "" : `Outline of page ${page.id}:\n`}${body}`
  },
  fromSnapshot: (doc, bytes, who) =>
    Effect.try({
      try: () => writeModel(doc, decodeDoc(new TextDecoder().decode(bytes)), who),
      catch: () => new OpError("The saved version could not be read.")
    }),
  apply(doc, ops: ReadonlyArray<DocOp>, who) {
    return Effect.suspend((): Effect.Effect<Applied, OpError> => {
      const before = modelOf(doc)
      const result = applyDocOps(before, ops)
      if (!result.ok) return Effect.fail(new OpError(result.error, docAdapter.outline(doc, {})))
      writeModel(doc, result.model, who)
      // ponytail: the saved version number is stamped by the room that cuts versions (W5); the adapter does not know it.
      return Effect.succeed({ version: 0, summary: result.summary })
    })
  }
}
