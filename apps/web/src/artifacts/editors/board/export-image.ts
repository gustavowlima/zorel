// Export of the selection: the SVG comes from board-core (`toSvg`, the same drawing as the previews), the PNG is that SVG painted
// on a canvas. Browser APIs only here; the controller decides what to export.
import { type Board, copyBoard, parseBoard, toSvg } from "@zorel/board-core"

/** Text on the clipboard; a refusal (no permission, no API) is not worth a message. */
export const writeClipboard = (text: string | null): void => { if (text) void navigator.clipboard?.writeText(text).catch(() => undefined) }

/** The selected elements (with what a copy brings along: a frame's children, arrows between them) as an SVG, or null when empty. */
export const selectionSvg = (board: Board, ids: ReadonlySet<string>): string | null => {
  const text = copyBoard(board, ids)
  return text ? toSvg(parseBoard(text).board) : null
}

/** The width and height an SVG declares on its root. */
export const svgSize = (svg: string): { w: number; h: number } => {
  const read = (name: string): number => Number(new RegExp(`<svg[^>]*\\s${name}="([\\d.]+)"`).exec(svg)?.[1] ?? 0)
  return { w: read("width"), h: read("height") }
}

const CANVAS_MAX = 8192 // px per side: browsers refuse larger canvases

/** Paints an SVG on a canvas at `scale` (capped) and returns the PNG. */
export const svgToPng = async (svg: string, scale = 2): Promise<Blob> => {
  const { w, h } = svgSize(svg)
  if (!w || !h) throw new Error("empty svg")
  const k = Math.min(scale, CANVAS_MAX / Math.max(w, h))
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }))
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const canvas = document.createElement("canvas")
    canvas.width = Math.round(w * k)
    canvas.height = Math.round(h * k)
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height)
    return await new Promise<Blob>((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error("png"))), "image/png"))
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** Offers a blob as a download. */
export const saveBlob = (blob: Blob, name: string): void => {
  const a = document.createElement("a")
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
