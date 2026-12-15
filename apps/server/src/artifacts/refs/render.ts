// The image of an artifact, or of a part of it, as SVG (spec 044 embedded references). Pure and deterministic. A dictionary by
// kind: a board draws with board-core, a document with doc-core, everything else is a titled card, so every kind embeds.
import { type Board, copyBoard, emptyBoard, parseBoard, toSvg } from "@zorel/board-core"
import { decodeDoc, docTargetBlocks, docToSvg } from "@zorel/doc-core"

export interface Rendered { readonly svg: string; readonly w: number; readonly h: number }
export interface Target { readonly kind: string; readonly id: string }
export interface RenderInput {
  readonly kind: string
  readonly title: string
  /** The saved bytes; empty = nothing saved yet; null = could not be read (too big, gone): a card, or no target. */
  readonly bytes: Uint8Array | null
  readonly target?: Target | undefined
  readonly w: number
}
/** undefined = the target is not in this artifact. */
type Renderer = (i: RenderInput) => Rendered | undefined

export const MIN_W = 96
export const MAX_W = 1200
export const DEFAULT_W = 480
export const clampWidth = (w: number): number => (Number.isFinite(w) ? Math.min(MAX_W, Math.max(MIN_W, Math.round(w))) : DEFAULT_W)

const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

/** A titled placeholder: the kind in capitals, then the title cut to what fits. */
export const cardSvg = (kind: string, title: string, w: number): Rendered => {
  const h = Math.round(w / 2)
  const size = Math.max(10, Math.round(w / 24))
  const fit = Math.max(4, Math.floor((w - 32) / (size * 0.55)))
  const shown = title.length > fit ? `${title.slice(0, fit - 1)}…` : title
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><rect width="${w}" height="${h}" rx="8" fill="#F3F4F6"/>` +
    `<text x="16" y="${Math.round(h / 2 - size * 0.4)}" font-size="${Math.round(size * 0.8)}" font-family="system-ui,sans-serif" letter-spacing="1" fill="#6B7280">${esc(kind.toUpperCase())}</text>` +
    `<text x="16" y="${Math.round(h / 2 + size)}" font-size="${size}" font-family="system-ui,sans-serif" font-weight="700" fill="#1F2937">${esc(shown)}</text></svg>`
  return { svg, w, h }
}

/** toSvg sizes its picture by the content; the embed scales it to the width asked, keeping the proportions. */
const fitWidth = (svg: string, w: number): Rendered => {
  const box = /viewBox="[-\d.]+ [-\d.]+ ([\d.]+) ([\d.]+)"/.exec(svg)
  const [vw, vh] = [Number(box?.[1] ?? w), Number(box?.[2] ?? w)]
  const h = Math.max(1, Math.round((w * vh) / (vw || 1)))
  return { svg: svg.replace(/ width="[\d.]+" height="[\d.]+">/, ` width="${w}" height="${h}">`), w, h }
}

const boardOf = (bytes: Uint8Array): Board => (bytes.length === 0 ? emptyBoard() : parseBoard(new TextDecoder().decode(bytes)).board)

const boardRender: Renderer = ({ bytes, target, kind, title, w }) => {
  if (bytes === null) return target ? undefined : cardSvg(kind, title, w)
  let scene: Board
  try {
    scene = boardOf(bytes)
  } catch {
    return target ? undefined : cardSvg(kind, title, w)
  }
  if (!target) return fitWidth(toSvg(scene), w)
  if (target.kind !== "frame" || !scene.elements.some((e) => e.id === target.id && e.type === "frame")) return undefined
  const part = copyBoard(scene, new Set([target.id])) // the frame and what sits in it, as the web export does
  return part ? fitWidth(toSvg(parseBoard(part).board), w) : undefined
}

const docRender: Renderer = ({ bytes, target, kind, title, w }) => {
  if (bytes === null) return target ? undefined : cardSvg(kind, title, w)
  let blocks: ReturnType<typeof docTargetBlocks>
  try {
    blocks = docTargetBlocks(decodeDoc(new TextDecoder().decode(bytes)), target)
  } catch {
    return target ? undefined : cardSvg(kind, title, w)
  }
  return blocks && docToSvg(blocks, w)
}

/** Kinds that have a drawing of their own. Others (sheet, files, ...) are cards; a card has no parts, so a target is not found. */
const RENDERERS: Readonly<Record<string, Renderer>> = { board: boardRender, document: docRender }
/** Kinds whose saved bytes the renderer reads. */
export const READS_BYTES = (kind: string): boolean => kind in RENDERERS

export const render = (input: RenderInput): Rendered | undefined => (RENDERERS[input.kind] ?? ((i) => (i.target ? undefined : cardSvg(i.kind, i.title, i.w))))(input)
