// What Markdown cannot say but an artifact document keeps (spec 044, "doc schema decision"): underline, font family and
// font size live as marks in the live document; in the Markdown snapshot they are inline HTML (`<u>`, `<span style>`) that
// the reader (rich mode only) parses back. Everything here is an allow-list: a tag outside it stays plain source text.
import type { Font } from "./markdown"

/** The families the toolbar offers; the only ones the snapshot writes and reads. */
export const FONT_FAMILIES = ["Arial", "Georgia", "Verdana", "Trebuchet MS", "Times New Roman", "Courier New"] as const
/** The sizes the toolbar offers (px); the snapshot reads any whole size between MIN_SIZE and MAX_SIZE. */
export const FONT_SIZES = [10, 12, 14, 16, 18, 24, 32, 48] as const
export const MIN_SIZE = 8
export const MAX_SIZE = 96

/** The canonical family for a CSS value (quotes and case ignored), or undefined when it is not on the list. */
export const familyOf = (value: string): string | undefined => {
  const bare = value.trim().replace(/^["']|["']$/g, "").toLowerCase()
  return FONT_FAMILIES.find((each) => each.toLowerCase() === bare)
}

/** The px size of a CSS value like `18px`, or undefined when it is not a whole size in range. */
export const sizeOf = (value: string): number | undefined => {
  const found = /^(\d{1,3})px$/.exec(value.trim())
  const size = found ? Number(found[1]) : NaN
  return size >= MIN_SIZE && size <= MAX_SIZE ? size : undefined
}

export interface HtmlTag {
  name: "u" | "span"
  close: boolean
  font?: Font
}

/** An inline HTML source as one of the tags the snapshot writes, or null for any other HTML. */
export function htmlTag(html: string): HtmlTag | null {
  if (html === "<u>") return { name: "u", close: false }
  if (html === "</u>") return { name: "u", close: true }
  if (html === "</span>") return { name: "span", close: true }
  const found = /^<span style="([^"]*)">$/.exec(html)
  if (!found) return null
  const font: Font = {}
  for (const declaration of found[1]!.split(";")) {
    if (declaration.trim() === "") continue
    const [name = "", ...value] = declaration.split(":")
    const text = value.join(":")
    const key = name.trim().toLowerCase()
    const family = key === "font-family" ? familyOf(text) : undefined
    const size = key === "font-size" ? sizeOf(text) : undefined
    if (family) font.family = family
    else if (size) font.size = size
    else return null
  }
  return font.family || font.size ? { name: "span", close: false, font } : null
}

/** The opening tag of a font span (family and size already allow-listed). */
export const spanOpen = (font: Font): string =>
  `<span style="${[font.family && `font-family:${font.family}`, font.size && `font-size:${font.size}px`].filter(Boolean).join(";")}">`

/** An image address a document may carry: https, or a relative path (an artifact's bytes). No other scheme, no `//host`. */
export function safeImageUrl(url: string): boolean {
  const text = url.trim()
  if (text === "" || /[\s\u0000-\u001f]/.test(text) || text.startsWith("//") || text.startsWith("\\")) return false
  return /^https:\/\//i.test(text) || !/^[a-z][a-z0-9+.-]*:/i.test(text)
}
