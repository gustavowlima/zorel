// Pictures on the board: the bitmaps the renderer draws (thumbnails from the artifact thumb route, loaded only for the
// elements on screen) and the upload that turns a picked or pasted file into an image artifact. Elements store the
// artifact id, never bytes.
import { artifactThumbPath, artifactUploadPath, type ArtifactMeta } from "@zorel/client"
import { engine } from "../../../engine"
import { platform } from "../../../platform"
import { toBytes } from "../../../platform/bytes"
import { artifactBytes } from "../../shell/bytes"

export type ThumbWidth = 96 | 480 | 960
/** What the drawing code needs: the bitmap when it is ready (null: draw the placeholder) and the failure state. */
export interface ImageSource {
  bitmap(artifactId: string, screenPx: number): ImageBitmap | null
  failed(artifactId: string): boolean
}

/** The smallest thumbnail that is not blurry at `px` device pixels wide. */
export const thumbWidthFor = (px: number): ThumbWidth => (px <= 96 ? 96 : px <= 480 ? 480 : 960)

export const MAX_IMAGE_BYTES = 20 * 1024 * 1024
export const isImageFile = (f: Pick<File, "type" | "size">) => f.type.startsWith("image/") && f.size > 0 && f.size <= MAX_IMAGE_BYTES

const defaultLoad = async (id: string, width: ThumbWidth): Promise<ImageBitmap> => {
  const raw = await platform.call<ArrayBuffer | number[]>("engine_download", { path: artifactThumbPath(id, width) })
  return createImageBitmap(new Blob([toBytes(raw).buffer as ArrayBuffer], { type: "image/webp" }))
}

/** Bitmaps by artifact and width. A bigger width replaces a smaller one once loaded; the smaller one is drawn meanwhile. */
export class ImageStore implements ImageSource {
  private readonly ready = new Map<string, { width: ThumbWidth; bitmap: ImageBitmap }>()
  private readonly loading = new Set<string>()
  private readonly bad = new Set<string>()

  constructor(private readonly onLoad: () => void, private readonly load: (id: string, width: ThumbWidth) => Promise<ImageBitmap> = defaultLoad, private readonly limit = 64) {}

  bitmap(id: string, px: number): ImageBitmap | null {
    const want = thumbWidthFor(px)
    const have = this.ready.get(id)
    if ((!have || have.width < want) && !this.loading.has(id) && !this.bad.has(id)) this.fetch(id, want)
    if (have) { this.ready.delete(id); this.ready.set(id, have) } // most recently used last
    return have?.bitmap ?? null
  }

  failed = (id: string) => this.bad.has(id)

  private fetch(id: string, width: ThumbWidth) {
    this.loading.add(id)
    this.load(id, width).then(
      (bitmap) => {
        this.loading.delete(id)
        this.ready.get(id)?.bitmap.close?.()
        this.ready.set(id, { width, bitmap })
        for (const [old, v] of this.ready) {
          if (this.ready.size <= this.limit) break
          v.bitmap.close?.()
          this.ready.delete(old)
        }
        this.onLoad()
      },
      () => {
        this.loading.delete(id)
        this.bad.add(id) // not retried while the board is open
        this.onLoad()
      }
    )
  }

  destroy() {
    for (const { bitmap } of this.ready.values()) bitmap.close?.()
    this.ready.clear()
  }
}

/** The size a picture takes on the board: its own, scaled down to fit `max` on the longer side. */
export const fitSize = (w: number, h: number, max = 480): { w: number; h: number } => {
  if (!(w > 0 && h > 0)) return { w: 240, h: 180 }
  const k = Math.min(1, max / Math.max(w, h))
  return { w: Math.round(w * k), h: Math.round(h * k) }
}

/** Uploads `file` as an image artifact owned by the board (when given: kept out of the library) and reads its own size. */
export async function uploadImage(file: File, boardId?: string): Promise<{ id: string; w: number; h: number }> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const [meta, size] = await Promise.all([
    platform.call<ArtifactMeta>("engine_upload", bytes, {
      headers: { "x-upload-path": artifactUploadPath({ title: file.name, ...(boardId && { parent: boardId }) }), "x-file-name": encodeURIComponent(file.name || "image"), "x-file-type": file.type }
    }),
    createImageBitmap(file).then((b) => { const s = { w: b.width, h: b.height }; b.close?.(); return s }, () => ({ w: 0, h: 0 }))
  ])
  return { id: meta.id, ...size }
}

/** An image artifact as a file again (a picture pasted from another board is sent once more, to belong to this one). */
export async function imageFile(id: string): Promise<File> {
  const [meta, versions, bytes] = await Promise.all([engine.artifacts.get(id), engine.artifacts.versions(id), artifactBytes(id)])
  const type = versions.find((v) => v.n === meta.currentVersion)?.contentType ?? ""
  return new File([bytes], meta.title, { type })
}
