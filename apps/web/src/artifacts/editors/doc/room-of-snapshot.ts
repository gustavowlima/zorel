// An old version of a document as a local room: its pages (or its one page) written into a Y.Doc the same way the server does,
// so the read-only editor shows the pages panel and the text exactly as they were. Null when the bytes are not readable.
import { getSchema } from "@tiptap/core"
import { prosemirrorJSONToYXmlFragment } from "@tiptap/y-tiptap"
import { createExtensions, decodeDoc, fieldOf, writePages } from "@zorel/doc-core"
import * as Y from "yjs"
import { localRoomOf } from "../../shared/local-room"
import type { LiveRoom } from "../../shell/types"

const schema = getSchema(createExtensions(undefined, { rich: true }))

export function roomOfSnapshot(bytes: Uint8Array): LiveRoom | null {
  try {
    const model = decodeDoc(new TextDecoder().decode(bytes))
    const doc = new Y.Doc()
    writePages(doc, model.pages.map(({ id, title }) => ({ id, title })))
    for (const page of model.pages) prosemirrorJSONToYXmlFragment(schema, page.tree, doc.getXmlFragment(fieldOf(page.id)))
    return localRoomOf(doc)
  } catch {
    return null
  }
}
