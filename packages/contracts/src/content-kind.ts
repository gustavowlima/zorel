// What a file is, from its name (and the server's mime when the name says nothing): one table for the server (which raw
// types it serves and their caps), the Files panel, the attachment dialog and the phone (spec 043 §1). Pure.
import { PICTURE_TYPES } from "./files"

export type ContentKind = "text" | "code" | "markdown" | "image" | "audio" | "video" | "pdf" | "csv" | "sheet" | "html" | "svg" | "mermaid" | "math" | "unsupported"
export interface KindRule { readonly kind: ContentKind; readonly mime: string; readonly maxBytes: number }

const MB = 1024 * 1024
// The read caps of 043 §5.
export const KIND_CAPS = { text: 1 * MB, image: 20 * MB, media: 200 * MB, pdf: 50 * MB, sheet: 20 * MB, html: 1 * MB } as const

const rule = (kind: ContentKind, mime: string, maxBytes: number): KindRule => ({ kind, mime, maxBytes })
const text = (kind: "text" | "code" | "markdown" | "csv" | "html" | "svg", mime: string) => rule(kind, mime, kind === "csv" ? KIND_CAPS.sheet : KIND_CAPS.text)
const code = (mime = "text/plain") => text("code", mime)

const IMAGES = Object.fromEntries(Object.entries(PICTURE_TYPES).map(([ext, mime]) => [ext, rule("image", mime, KIND_CAPS.image)]))
const CODE_EXTENSIONS = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json", ".yaml", ".yml", ".toml", ".rs", ".py", ".go", ".java", ".kt", ".swift", ".c", ".h", ".cpp", ".hpp", ".cs", ".rb", ".php", ".sh", ".sql", ".css", ".scss", ".xml", ".lua"]

/** By extension, lower case with the dot. An SVG can run script, so it travels as text, never as its own bytes, and is drawn only as an <img>. */
export const BY_EXTENSION: Readonly<Record<string, KindRule>> = {
  ...IMAGES,
  ...Object.fromEntries(CODE_EXTENSIONS.map((ext) => [ext, code()])),
  ".txt": text("text", "text/plain"),
  ".log": text("text", "text/plain"),
  ".md": text("markdown", "text/markdown"),
  ".markdown": text("markdown", "text/markdown"),
  ".csv": text("csv", "text/csv"),
  ".html": text("html", "text/html"),
  ".htm": text("html", "text/html"),
  ".xlsx": rule("sheet", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", KIND_CAPS.sheet),
  ".pdf": rule("pdf", "application/pdf", KIND_CAPS.pdf),
  ".mp3": rule("audio", "audio/mpeg", KIND_CAPS.media),
  ".wav": rule("audio", "audio/wav", KIND_CAPS.media),
  ".ogg": rule("audio", "audio/ogg", KIND_CAPS.media),
  ".m4a": rule("audio", "audio/mp4", KIND_CAPS.media),
  ".mp4": rule("video", "video/mp4", KIND_CAPS.media),
  ".webm": rule("video", "video/webm", KIND_CAPS.media),
  ".mov": rule("video", "video/quicktime", KIND_CAPS.media),
  ".svg": text("svg", "image/svg+xml")
}

/** The fallback when the extension is unknown: the server's mime, exact. */
export const BY_MIME: Readonly<Record<string, ContentKind>> = {
  "text/plain": "text",
  "text/markdown": "markdown",
  "text/csv": "csv",
  "text/html": "html",
  "application/json": "code",
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "sheet",
  ...Object.fromEntries(Object.values(PICTURE_TYPES).map((mime) => [mime, "image" as const]))
}

/** The language word after a code fence's backticks. */
export const BY_FENCE: Readonly<Record<string, ContentKind>> = { mermaid: "mermaid", math: "math", latex: "math", csv: "csv", html: "html", svg: "svg" }

const UNSUPPORTED = rule("unsupported", "application/octet-stream", 0)
const MIME_RULES: Readonly<Partial<Record<ContentKind, KindRule>>> = Object.fromEntries(Object.values(BY_EXTENSION).map((r) => [r.kind, r]))

// The extension of the last path part (split on `/` and `\`); a dotfile has none.
const extensionOf = (name: string): string => {
  const base = name.slice(Math.max(name.lastIndexOf("/"), name.lastIndexOf("\\")) + 1)
  const dot = base.lastIndexOf(".")
  return dot > 0 ? base.slice(dot).toLowerCase() : ""
}

/** The extension wins over the mime (a server's mime may lie); unknown extension, then mime, then `unsupported`. */
export const kindOfFile = (name: string, mime?: string, size?: number): { kind: ContentKind; rule: KindRule; tooLarge: boolean } => {
  const byName = BY_EXTENSION[extensionOf(name)]
  const type = mime?.split(";")[0]?.trim().toLowerCase() ?? ""
  const byMime = BY_MIME[type]
  const found = byName ?? (byMime ? MIME_RULES[byMime] : type.startsWith("text/") ? MIME_RULES.text : undefined) ?? UNSUPPORTED
  return { kind: found.kind, rule: found, tooLarge: size !== undefined && found.maxBytes > 0 && size > found.maxBytes }
}

/** A fence's language to the kind that previews it; anything else is code. */
export const kindOfFence = (language: string | undefined): ContentKind => BY_FENCE[language?.trim().toLowerCase() ?? ""] ?? "code"
