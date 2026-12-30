// An embedded artifact in the snapshot (spec 044 embedded references): one HTML comment line `<!--zref:{json}-->`, invisible when
// the Markdown is rendered and kept as source by a plain reader. The JSON never holds `>` (escaped), so it cannot end the comment.
const PREFIX = "<!--zref:"
const SUFFIX = "-->"

export const embedComment = (ref: Record<string, unknown>): string => `${PREFIX}${JSON.stringify(ref).replace(/>/g, "\\u003e")}${SUFFIX}`

/** The reference inside such a comment, or undefined for any other HTML (or a comment that is not a reference object). */
export const refOfComment = (html: string): Record<string, unknown> | undefined => {
  const text = html.trim()
  if (!text.startsWith(PREFIX) || !text.endsWith(SUFFIX)) return undefined
  try {
    const ref: unknown = JSON.parse(text.slice(PREFIX.length, -SUFFIX.length))
    return ref && typeof ref === "object" && !Array.isArray(ref) && typeof (ref as { artifact?: unknown }).artifact === "string" ? (ref as Record<string, unknown>) : undefined
  } catch {
    return undefined
  }
}

/** A reference marked `"as":"table"` is a sheet shown inline, not a card (the word is from when it was a data table): the same comment line, so a plain reader and the used-in index see one wire format. */
export const TABLE_MARK = "table"
export const dataTableOf = (ref: Record<string, unknown>): { kind: "dataTable"; ref: Record<string, unknown> } | undefined => {
  if (ref.as !== TABLE_MARK) return undefined
  const { as: _as, ...rest } = ref
  return { kind: "dataTable", ref: rest }
}
