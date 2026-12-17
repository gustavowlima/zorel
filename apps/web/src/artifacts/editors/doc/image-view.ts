// How an image is drawn in the document. An address of an artifact's bytes (`/api/artifacts/:id/bytes`) cannot be loaded by
// the page itself (the engine's secret lives in the shell), so it is fetched through the shell and shown from a blob URL;
// an https address is the browser's to load.
import type { Editor } from "@tiptap/core"
import type { Node as ProseNode } from "@tiptap/pm/model"
import { artifactBytes } from "../../shell/bytes"

const ARTIFACT_BYTES = /^\/api\/artifacts\/([^/?#]+)\/bytes(?:\?v=(\d+))?$/

/** The id and version an artifact bytes path names, or null for any other address. */
export const artifactOfPath = (src: string): { id: string; version?: number } | null => {
  const found = ARTIFACT_BYTES.exec(src)
  return found ? { id: decodeURIComponent(found[1]!), ...(found[2] ? { version: Number(found[2]) } : {}) } : null
}

/** The narrowest a picture may be dragged to (px). */
export const MIN_IMAGE_WIDTH = 48

/** The width a drag asks for, kept between the minimum and the room there is. */
export const clampWidth = (asked: number, room: number): number => Math.round(Math.min(Math.max(asked, MIN_IMAGE_WIDTH), Math.max(room, MIN_IMAGE_WIDTH)))

/** A Tiptap node view for the image node: an `<img>` whose source is resolved as above, with a corner handle to resize it (the width is kept in the node). */
export function imageNodeView(first: ProseNode, editor?: Editor, getPos?: () => number | undefined) {
  const wrap = document.createElement("span")
  wrap.className = "zr-img-wrap"
  const img = document.createElement("img")
  wrap.append(img)
  let current = first
  let shown: string | null = null
  let blob: string | null = null
  const size = (node: ProseNode) => {
    const width = Number(node.attrs.width) || 0
    img.style.width = width > 0 ? `${width}px` : ""
  }
  const show = (node: ProseNode) => {
    current = node
    size(node)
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
  if (editor && getPos) {
    const handle = document.createElement("span")
    handle.className = "zr-img-handle"
    handle.setAttribute("aria-hidden", "true")
    handle.addEventListener("pointerdown", (down) => {
      if (!editor.isEditable) return
      down.preventDefault()
      down.stopPropagation()
      const start = { x: down.clientX, width: img.getBoundingClientRect().width }
      const room = () => (wrap.closest(".ProseMirror") as HTMLElement | null)?.clientWidth ?? start.width
      const move = (e: PointerEvent) => { img.style.width = `${clampWidth(start.width + e.clientX - start.x, room())}px` }
      const up = (e: PointerEvent) => {
        window.removeEventListener("pointermove", move)
        window.removeEventListener("pointerup", up)
        const width = clampWidth(start.width + e.clientX - start.x, room())
        const pos = getPos()
        if (pos === undefined) return
        editor.view.dispatch(editor.view.state.tr.setNodeMarkup(pos, undefined, { ...current.attrs, width }))
      }
      window.addEventListener("pointermove", move)
      window.addEventListener("pointerup", up)
    })
    wrap.append(handle)
  }
  show(first)
  return {
    dom: wrap,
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
