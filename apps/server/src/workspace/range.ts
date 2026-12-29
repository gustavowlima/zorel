// The Range header of a byte request (media seeks). One range only; a multi-range or a malformed header is ignored
// (the whole file is sent), a range past the end is unsatisfiable (416). Pure.
export type ByteRange = { start: number; end: number } | "unsatisfiable" | undefined

export function parseRange(header: string | null | undefined, size: number): ByteRange {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? "")
  if (!m || (m[1] === "" && m[2] === "")) return undefined
  if (size === 0) return "unsatisfiable"
  if (m[1] === "") {
    const last = Number(m[2]) // "-N": the last N bytes
    return last === 0 ? "unsatisfiable" : { start: Math.max(0, size - last), end: size - 1 }
  }
  const start = Number(m[1])
  const end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1)
  return start >= size || end < start ? "unsatisfiable" : { start, end }
}
