// The HTTP `Range` header of one byte range (RFC 9110), against an object of `size` bytes. A header that is not one
// satisfiable single `bytes=` range is ignored (the whole object), as the RFC allows; a range past the end is a 416.
export type RangeResult = { readonly kind: "full" } | { readonly kind: "partial"; readonly start: number; readonly end: number } | { readonly kind: "unsatisfiable" }

const FULL: RangeResult = { kind: "full" }
const SPEC = /^bytes=(\d*)-(\d*)$/

export const parseRange = (header: string | null | undefined, size: number): RangeResult => {
  const m = SPEC.exec(header?.trim() ?? "")
  if (!m || (m[1] === "" && m[2] === "")) return FULL // absent, not bytes, several ranges, or just "-"
  const [first, last] = [m[1]!, m[2]!]
  if (first === "") {
    const n = Number(last) // the last n bytes
    return n === 0 || size === 0 ? { kind: "unsatisfiable" } : { kind: "partial", start: Math.max(0, size - n), end: size - 1 }
  }
  const start = Number(first)
  if (last !== "" && Number(last) < start) return FULL // an invalid range is ignored
  if (start >= size) return { kind: "unsatisfiable" }
  return { kind: "partial", start, end: last === "" ? size - 1 : Math.min(Number(last), size - 1) }
}
