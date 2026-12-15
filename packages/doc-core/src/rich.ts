// What Markdown cannot say but an artifact document keeps (spec 044, "doc schema decision"): underline, font family and
// font size, text colour and highlight live as marks in the live document; in the Markdown snapshot they are inline HTML (`<u>`, `<span style>`) that
// the reader (rich mode only) parses back. Everything here is an allow-list: a tag outside it stays plain source text.
import { normalizeHexColor } from "@zorel/contracts/hex-color"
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

/** The canonical "#rrggbb" of a text colour or highlight (a "#rgb" or "#RRGGBB" too), or undefined: names and functions never pass. */
export const colorOf = (value: unknown): string | undefined => normalizeHexColor(value) ?? undefined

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
    const color = key === "color" ? colorOf(text) : undefined
    const background = key === "background-color" ? colorOf(text) : undefined
    if (family) font.family = family
    else if (size) font.size = size
    else if (color) font.color = color
    else if (background) font.background = background
    else return null
  }
  return font.family || font.size || font.color || font.background ? { name: "span", close: false, font } : null
}

/** Whether a font carries anything the span writes. */
export const hasFont = (font: Font | undefined): font is Font => !!(font?.family || font?.size || font?.color || font?.background)

/** The opening tag of a font span (family, size and colours already allow-listed). */
export const spanOpen = (font: Font): string =>
  `<span style="${[font.family && `font-family:${font.family}`, font.size && `font-size:${font.size}px`, font.color && `color:${font.color}`, font.background && `background-color:${font.background}`].filter(Boolean).join(";")}">`

/** An image address a document may carry: https, or a relative path (an artifact's bytes). No other scheme, no `//host`. */
export function safeImageUrl(url: string): boolean {
  const text = url.trim()
  if (text === "" || /\s/.test(text) || [...text].some((ch) => ch.charCodeAt(0) <= 0x1f) || text.startsWith("//") || text.startsWith("\\")) return false
  return /^https:\/\//i.test(text) || !/^[a-z][a-z0-9+.-]*:/i.test(text)
}

/** The live fields a document may hold (rich mode): written in Markdown as `{{kind}}`, drawn by the editor from the artifact's facts. */
export const FIELD_KINDS = ["updatedAt", "createdAt", "creator", "lastEditor", "today"] as const
export type FieldKind = (typeof FIELD_KINDS)[number]
export const isFieldKind = (value: string): value is FieldKind => (FIELD_KINDS as readonly string[]).includes(value)
const FIELD_NAMES = FIELD_KINDS.join("|")
/** A token in text: an optional backslash (a literal, escaped brace) then `{{kind}}`. A kind outside the list never matches. */
export const fieldTokens = () => new RegExp(`(\\\\)?\\{\\{(${FIELD_NAMES})\\}\\}`, "g")
/** Whether the text at the start of `text` is a field token (the writer escapes the first brace of a literal one). */
export const startsField = (text: string) => new RegExp(`^\\{\\{(${FIELD_NAMES})\\}\\}`).test(text)

/** A stable block id: short, lower-case, so it is safe in a URL fragment and in an HTML comment. */
export const isBlockId = (value: string): boolean => /^[a-z0-9]{4,16}$/.test(value)
/** The comment a heading carries in the snapshot when it is a link target (invisible when the Markdown is rendered). */
export const idComment = (id: string): string => `<!--zid:${id}-->`
/** The id inside such a comment, or undefined for any other inline HTML. */
export const idOfComment = (html: string): string | undefined => {
  const id = /^<!--zid:([a-z0-9]+)-->$/.exec(html)?.[1]
  return id && isBlockId(id) ? id : undefined
}
