// Embeds on the board canvas, outside React: the references of the embed elements are watched through the shared ref store
// (one batched resolve for all of them, revalidated on focus and, for a "live" one, every 30 s) and the resolved preview image
// is loaded once and kept in a small LRU. The drawing code only asks `snapshot` / `preview`; a change calls `onChange`
// (the renderer repaints). Nothing here throws into the render loop: a failed preview leaves the card without a picture.
import type { ArtifactRef } from "@zorel/client"
import { platform } from "../../../platform"
import { toBytes } from "../../../platform/bytes"
import { defaultRefStore, type RefStore, type ResolvedSnapshot } from "../../shared/embed"
import { refKey } from "../../shared/embed/ref-address"

/** What the embed drawer needs. */
export interface EmbedSource {
  snapshot(ref: ArtifactRef): ResolvedSnapshot
  /** The preview image of a resolved reference when it is ready (null while loading or when it failed). */
  preview(ref: ArtifactRef): CanvasImageSource | null
}

type Loader = (url: string) => Promise<CanvasImageSource>

/** The engine's preview (an SVG, or a WebP) as an image the canvas can draw. */
const defaultLoad: Loader = async (url) => {
  const raw = await platform.call<ArrayBuffer | number[]>("engine_download", { path: url })
  const bytes = toBytes(raw)
  const type = bytes[0] === 0x52 ? "image/webp" : "image/svg+xml" // RIFF = WebP
  const object = URL.createObjectURL(new Blob([bytes.buffer as ArrayBuffer], { type }))
  try {
    const img = new Image()
    img.src = object
    await img.decode()
    return img
  } finally {
    URL.revokeObjectURL(object)
  }
}

const watchKey = (ref: ArtifactRef): string => `${refKey(ref)}|${ref.mode}`

export class EmbedStore implements EmbedSource {
  private readonly watched = new Map<string, () => void>()
  private readonly images = new Map<string, CanvasImageSource>()
  private readonly loading = new Set<string>()
  private readonly bad = new Set<string>()
  private store: RefStore | undefined

  constructor(private readonly onChange: () => void, private readonly load: Loader = defaultLoad, private readonly limit = 48, private readonly stores: () => RefStore = defaultRefStore) {}

  /** Watches exactly these references: new ones are subscribed (and resolved), gone ones released. */
  watch(refs: ReadonlyArray<ArtifactRef>): void {
    const wanted = new Map(refs.map((r) => [watchKey(r), r]))
    for (const [key, stop] of this.watched) if (!wanted.has(key)) { stop(); this.watched.delete(key) }
    if (!wanted.size) return
    this.store ??= this.stores()
    const store = this.store
    for (const [key, ref] of wanted) if (!this.watched.has(key)) this.watched.set(key, store.subscribe(ref, () => this.onChange()))
  }

  snapshot(ref: ArtifactRef): ResolvedSnapshot {
    return this.store?.peek(ref) ?? { state: "loading" }
  }

  preview(ref: ArtifactRef): CanvasImageSource | null {
    const resolved = this.snapshot(ref).resolved
    const url = resolved?.state === "ok" ? resolved.preview?.url : undefined
    if (!url) return null
    const key = `${url}|${resolved?.etag ?? ""}`
    const have = this.images.get(key)
    if (have) { this.images.delete(key); this.images.set(key, have); return have } // most recently used last
    if (!this.loading.has(key) && !this.bad.has(key)) this.fetch(key, url)
    return null
  }

  private fetch(key: string, url: string): void {
    this.loading.add(key)
    this.load(url).then(
      (image) => {
        this.loading.delete(key)
        this.images.set(key, image)
        for (const old of this.images.keys()) { if (this.images.size <= this.limit) break; this.images.delete(old) }
        this.onChange()
      },
      () => { this.loading.delete(key); this.bad.add(key) } // a preview is a nicety: the card stays as it is
    )
  }

  /** Asks the source again at once and forgets the picture of its current preview, so it loads anew. */
  refresh(ref: ArtifactRef): void {
    const resolved = this.snapshot(ref).resolved
    const url = resolved?.preview?.url
    if (url) { const key = `${url}|${resolved?.etag ?? ""}`; this.images.delete(key); this.bad.delete(key); this.loading.delete(key) }
    this.store ??= this.stores()
    this.store.refresh(ref)
    this.onChange()
  }

  destroy(): void {
    for (const stop of this.watched.values()) stop()
    this.watched.clear()
    this.images.clear()
  }
}
