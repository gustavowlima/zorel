// An SVG's text made ready to be drawn as an <img>: there a browser runs no script and asks nothing from the network, so a
// drawing from an agent or a file is safe to show. Undefined: it isn't an SVG a browser would draw.
const NS = 'xmlns="http://www.w3.org/2000/svg"'
const ROOT = /<svg(?=[\s>])[^>]*>/i

export const looksLikeSvg = (text: string) => /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(text) && /<\/svg>\s*$/i.test(text)

export type DrawingKind = "svg" | "mermaid"
/** What a finished code block draws: Mermaid by its name, an SVG by its content (it comes as `svg`, `xml` or `html`). */
export const drawingOf = (language: string | undefined, text: string): DrawingKind | undefined => (language?.toLowerCase() === "mermaid" ? "mermaid" : looksLikeSvg(text) ? "svg" : undefined)

export function readySvg(text: string): string | undefined {
  const root = ROOT.exec(text)?.[0]
  if (!root || !looksLikeSvg(text)) return undefined
  // An SVG written for a page often leaves its namespace out; as a picture it needs one.
  let head = /\sxmlns=/.test(root) ? root : root.replace(/^<svg/i, `<svg ${NS}`)
  // With a viewBox and no size in px a browser draws it 150 px high: its own box is its size.
  const box = /\sviewBox=["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*["']/i.exec(head)
  const sized = /\swidth=["'][\d.]+(px)?["']/i.test(head) && /\sheight=["'][\d.]+(px)?["']/i.test(head)
  if (box && !sized) head = head.replace(/\s(width|height)=("[^"]*"|'[^']*')/gi, "").replace(/^<svg/i, `<svg width="${box[1]}" height="${box[2]}"`)
  const ready = text.trim().replace(ROOT, () => head)
  return new DOMParser().parseFromString(ready, "image/svg+xml").querySelector("parsererror") ? undefined : ready
}

/** The drawing's own <title>, for who can't see it. */
export const svgTitle = (svg: string) => new DOMParser().parseFromString(svg, "image/svg+xml").documentElement.querySelector(":scope > title")?.textContent?.trim() || undefined

export const svgUrl = (svg: string) => `data:image/svg+xml,${encodeURIComponent(svg)}`
