// A line diff between two Markdown snapshots, for the version drawer. Longest common subsequence; documents past the
// budget fall back to "all removed, all added" instead of a slow table.
export interface DiffLine {
  kind: "same" | "add" | "del"
  text: string
}

const BUDGET = 4_000_000

export function textDiff(before: string, after: string): DiffLine[] {
  const a = before === "" ? [] : before.split("\n")
  const b = after === "" ? [] : after.split("\n")
  let head = 0
  while (head < a.length && head < b.length && a[head] === b[head]) head++
  let tail = 0
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++
  const x = a.slice(head, a.length - tail)
  const y = b.slice(head, b.length - tail)
  const lines = (kind: DiffLine["kind"], from: string[]): DiffLine[] => from.map((text) => ({ kind, text }))
  const middle: DiffLine[] = []
  if ((x.length + 1) * (y.length + 1) > BUDGET) middle.push(...lines("del", x), ...lines("add", y))
  else {
    const w = y.length + 1
    const lcs = new Uint32Array((x.length + 1) * w)
    for (let i = x.length - 1; i >= 0; i--)
      for (let j = y.length - 1; j >= 0; j--) lcs[i * w + j] = x[i] === y[j] ? lcs[(i + 1) * w + j + 1]! + 1 : Math.max(lcs[(i + 1) * w + j]!, lcs[i * w + j + 1]!)
    let i = 0
    let j = 0
    while (i < x.length && j < y.length) {
      if (x[i] === y[j]) {
        middle.push({ kind: "same", text: x[i++]! })
        j++
      } else if (lcs[(i + 1) * w + j]! >= lcs[i * w + j + 1]!) middle.push({ kind: "del", text: x[i++]! })
      else middle.push({ kind: "add", text: y[j++]! })
    }
    middle.push(...lines("del", x.slice(i)), ...lines("add", y.slice(j)))
  }
  return [...lines("same", a.slice(0, head)), ...middle, ...lines("same", a.slice(a.length - tail))]
}
