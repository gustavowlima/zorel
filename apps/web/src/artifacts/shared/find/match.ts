// Find in an artifact: the matching rules, pure. The document scans its text blocks and the sheet its cells with the same
// function, so case handling and escaping are decided here once.

export interface Range {
  readonly from: number
  readonly to: number
}

export interface FindOptions {
  readonly matchCase: boolean
}

/** More matches than this are not drawn or counted: a one-letter search in a long document stays cheap. */
export const MAX_MATCHES = 2000

const escapeRegex = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

const patternOf = (query: string, { matchCase }: FindOptions): RegExp => new RegExp(escapeRegex(query), matchCase ? "gu" : "giu")

/** The places `query` occurs in `text` (offsets), left to right, without overlap. An empty query finds nothing. */
export function findAll(text: string, query: string, options: FindOptions, limit = MAX_MATCHES): Range[] {
  if (query === "") return []
  const out: Range[] = []
  for (const hit of text.matchAll(patternOf(query, options))) {
    out.push({ from: hit.index, to: hit.index + hit[0].length })
    if (out.length >= limit) break
  }
  return out
}

/** `text` with every occurrence of `query` replaced (the replacement is literal: `$1` stays `$1`). */
export const replaceAll = (text: string, query: string, replacement: string, options: FindOptions): string =>
  query === "" ? text : text.replace(patternOf(query, options), () => replacement)

/** The match `by` steps from `at`, wrapping around; 0 when there is none. */
export const stepIndex = (at: number, total: number, by: number): number => (total === 0 ? 0 : (((at + by) % total) + total) % total)
