// An embed card seen through a recording canvas context: every state draws, none throws, and the preview is drawn when ready.
import type { BoardElement } from "@zorel/board-core"
import { SpatialIndex } from "@zorel/board-core"
import type { ArtifactRef } from "@zorel/client"
import { expect, test } from "vitest"
import { drawScene } from "./draw"
import type { EmbedSource } from "./embed-source"
import { resolvePalette } from "./palette"
import { createRouter } from "./routes"

const REF: ArtifactRef = { artifact: "a", mode: "card" }
const embed = (extra: Partial<BoardElement> = {}): BoardElement => ({ id: "e", type: "embed", x: 0, y: 0, w: 320, h: 240, rotation: 0, frameId: null, style: { color: "default" }, text: "", ref: REF, ...extra })

const draw = (el: BoardElement, embeds?: EmbedSource, zoom = 1) => {
  const texts: string[] = []
  const images: unknown[] = []
  const st: Record<string, unknown> = { measureText: (t: string) => ({ width: t.length * 7 }) }
  const ctx = new Proxy(st, {
    get: (t, k: string) => (k === "fillText" ? (text: string) => texts.push(text) : k === "drawImage" ? (img: unknown) => images.push(img) : k in t ? t[k] : () => {}),
    set: (t, k: string, v) => { t[k] = v; return true }
  }) as unknown as CanvasRenderingContext2D
  const board = { background: "default" as const, elements: [el] }
  drawScene(ctx, board, new SpatialIndex(board).query({ x: -1000, y: -1000, w: 4000, h: 4000 }), { zoom, panX: 0, panY: 0 }, { w: 2000, h: 1600 }, 1, resolvePalette(document.documentElement), undefined, createRouter(), embeds)
  return { texts, images }
}
const source = (state: string, extra: object = {}, image: CanvasImageSource | null = null): EmbedSource => ({ snapshot: () => ({ state, resolved: { ref: REF, state, ...extra } } as never), preview: () => image })

test("loading, denied, missing and unreachable each say so on the card; denied shows no title", () => {
  expect(draw(embed()).texts).toEqual(["Loading the embedded item", "Loading the embedded item"])
  expect(draw(embed(), source("denied", { title: "SECRET" })).texts.join()).not.toContain("SECRET")
  expect(draw(embed(), source("denied")).texts[0]).toBe("You do not have access")
  expect(draw(embed(), source("not_found")).texts[0]).toBe("The source was deleted or moved")
  expect(draw(embed(), source("unreachable")).texts[0]).toBe("Could not load the embedded item")
  expect(draw(embed(), source("something_new")).texts[0]).toBe("Could not load the embedded item")
})

test("an ok embed shows its title and draws the preview picture", () => {
  const img = { width: 480, height: 300 } as unknown as CanvasImageSource
  const out = draw(embed(), source("ok", { title: "Plan", kind: "document" }, img))
  expect(out.texts).toEqual(["Plan"])
  expect(out.images).toEqual([img])
})

test("an embed with no reference, or far zoomed out, draws only its box and never throws", () => {
  expect(draw(embed({ ref: undefined as never })).texts).toEqual([])
  expect(draw(embed(), source("ok", { title: "Plan" }), 0.1).texts).toEqual([])
})
