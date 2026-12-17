// A picture pasted or dropped into the document: uploaded as an artifact the document owns (kept out of the library, follows the
// document) and put in at the caret, or where it was dropped.
import { artifactBytesPath } from "@zorel/client"
import type { EditorView } from "@tiptap/pm/view"
import { uploadArtifact } from "../../../screens/artifacts/upload"

/** The largest picture taken from the clipboard or a drop. */
export const MAX_PICTURE_BYTES = 20 * 1024 * 1024

/** The pictures a paste or a drop carries (none when it is text, or a file that is not an image). */
export const pictureFiles = (data: DataTransfer | null | undefined): File[] =>
  [...(data?.files ?? [])].filter((f) => f.type.startsWith("image/") && f.size > 0 && f.size <= MAX_PICTURE_BYTES)

const baseName = (name: string) => name.replace(/\.[^.]+$/, "")

/** Uploads each picture and inserts it at `at` (the caret when absent). Failures are logged and skipped. */
export async function insertPictures(view: EditorView, files: readonly File[], owner: string, at?: number): Promise<void> {
  let pos = at ?? view.state.selection.from
  for (const file of files) {
    try {
      const { id } = await uploadArtifact(file, { parent: owner })
      const node = view.state.schema.nodes.image?.create({ src: artifactBytesPath(id), alt: baseName(file.name) || "image" })
      if (!node) return
      view.dispatch(view.state.tr.insert(Math.min(pos, view.state.doc.content.size), node))
      pos += node.nodeSize
    } catch (cause) {
      console.error("picture paste:", cause)
    }
  }
}
