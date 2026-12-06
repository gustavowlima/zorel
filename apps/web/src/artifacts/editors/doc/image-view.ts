// How an image is drawn in the document. An address of an artifact's bytes (`/api/artifacts/:id/bytes`) cannot be loaded by
// the page itself (the engine's secret lives in the shell), so it is fetched through the shell and shown from a blob URL;
// an https address is the browser's to load.
import type { Node as ProseNode } from "@tiptap/pm/model"
import { artifactBytes } from "../../shell/bytes"

const ARTIFACT_BYTES = /^\/api\/artifacts\/([^/?#]+)\/bytes(?:\?v=(\d+))?$/

/** The id and version an artifact bytes path names, or null for any other address. */
export const artifactOfPath = (src: string): { id: string; version?: number } | null => {
  const found = ARTIFACT_BYTES.exec(src)
  return found ? { id: decodeURIComponent(found[1]!), ...(found[2] ? { version: Number(found[2]) } : {}) } : null
}

/** A Tiptap node view for the image node: an `<img>` whose source is resolved as above. */
export function imageNodeView(first: ProseNode) {
  const img = document.createElement("img")
  let shown: string | null = null
  let blob: string | null = null
  const show = (node: ProseNode) => {
    img.alt = String(node.attrs.alt ?? "")
    img.title = String(node.attrs.title ?? "")
    const src = String(node.attrs.src ?? "")
    if (src === shown) return
    shown = src
    if (blob) URL.revokeObjectURL(blob)
    blob = null
    const artifact = artifactOfPath(src)
    if (!artifact) {
      img.src = src
      return
    }
    img.removeAttribute("src")
    void artifactBytes(artifact.id, artifact.version)
      .then((bytes) => {
        if (shown !== src || typeof URL.createObjectURL !== "function") return
        blob = URL.createObjectURL(new Blob([bytes]))
        img.src = blob
      })
      // The image stays empty (its description shows); nothing else in the document depends on it.
      .catch(() => undefined)
  }
  show(first)
  return {
    dom: img,
    update: (node: ProseNode) => {
      if (node.type !== first.type) return false
      show(node)
      return true
    },
    destroy: () => {
      if (blob) URL.revokeObjectURL(blob)
    }
  }
}
