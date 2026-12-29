// A board as a PNG, for an AI that looks at it (zorel_board_look): the same drawing as the card's preview. The renderer
// (WebAssembly) and its fonts travel inside the server's binary, so the machine needs no browser and no fonts of its own.
import { type Board, overlaps, type Rect, toSvg } from "@zorel/board-core"
import bold from "@expo-google-fonts/inter/700Bold/Inter_700Bold.ttf" with { type: "file" }
import regular from "@expo-google-fonts/inter/400Regular/Inter_400Regular.ttf" with { type: "file" }
import { initWasm, Resvg } from "@resvg/resvg-wasm"
import wasm from "@resvg/resvg-wasm/index_bg.wasm" with { type: "file" }
import { Effect } from "effect"

/** The longest side in pixels: past it, models shrink the picture themselves. */
const LONGEST = 1568
const FAMILY = "Inter"
/** How many pictures of the board are drawn; the others stay grey boxes. */
const MAX_IMAGES = 40

/** An image artifact's thumbnail (WebP) for whoever looks, or undefined when it has none or they may not open it. */
export type ThumbOf = (artifactId: string, width: number) => Effect.Effect<Uint8Array | undefined>

/** The board's pictures as data: addresses. The renderer doesn't read WebP, so each thumbnail becomes a PNG. */
const picturesOf = (board: Board, view: Rect | undefined, thumbOf: ThumbOf) => {
  const ids = new Set(board.elements.flatMap((e) => (e.type === "image" && e.artifactId && (!view || overlaps(e, view)) ? [e.artifactId] : [])))
  const one = (id: string) =>
    Effect.gen(function* () {
      const webp = yield* thumbOf(id, view ? 960 : 480)
      if (!webp) return []
      const png = yield* Effect.tryPromise(() => new Bun.Image(webp).png().bytes())
      return [[id, `data:image/png;base64,${Buffer.from(png).toString("base64")}`] as const]
    }).pipe(Effect.catch((e) => Effect.as(Effect.logWarning("a board's image could not be drawn", e), [])))
  return Effect.map(Effect.forEach([...ids].slice(0, MAX_IMAGES), one, { concurrency: 3 }), (found) => new Map(found.flat()))
}

const load = async () => {
  const [code, ...fontBuffers] = await Promise.all([wasm, regular, bold].map(async (path) => new Uint8Array(await Bun.file(path).arrayBuffer())))
  await initWasm(code!)
  return fontBuffers
}
let ready: ReturnType<typeof load> | undefined // loaded at the first picture, then kept

/** `view` is the part to draw, in board coordinates; without it, the whole board. `light` puts it on white, not on the canvas. */
export const boardPicture = (board: Board, { view, thumbOf = () => Effect.succeed(undefined), light = false }: { view?: Rect | undefined; thumbOf?: ThumbOf | undefined; light?: boolean } = {}) =>
  Effect.flatMap(picturesOf(board, view, thumbOf), (images) => Effect.tryPromise(async () => {
    ready ??= load()
    const fontBuffers = await ready
    const svg = toSvg(board, 32, { dark: !light, images, ...(view ? { view } : { min: { w: 480, h: 320 } }) })
    const [w, h] = [Number(/ width="([\d.]+)"/.exec(svg)?.[1]), Number(/ height="([\d.]+)"/.exec(svg)?.[1])]
    const drawn = new Resvg(svg, {
      fitTo: w >= h ? { mode: "width", value: LONGEST } : { mode: "height", value: LONGEST },
      font: { fontBuffers, defaultFontFamily: FAMILY, sansSerifFamily: FAMILY, serifFamily: FAMILY, monospaceFamily: FAMILY, cursiveFamily: FAMILY }
    })
    try {
      const image = drawn.render()
      try {
        return { png: image.asPng(), scale: LONGEST / Math.max(w, h) }
      } finally {
        image.free()
      }
    } finally {
      drawn.free()
    }
  }))
