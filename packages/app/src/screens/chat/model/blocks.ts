// A streaming-safe Markdown block reader (the web's zorel-markdown `Stream`): the text is cut into top-level blocks at
// blank lines outside a code fence, so a finished block is rendered once and only the open one (the tail) is read again
// as the reply grows. A blank line inside a list does not end it, and an unclosed fence stays one open block.

const LIST_ITEM = /^\s*([-*+]|\d+[.)])\s/
const FENCE = /^\s*(```|~~~)/

export interface Blocks {
  /** Blocks that cannot change any more. */
  closed: string[]
  /** The block still being written ("" when the text ends at a boundary). */
  open: string
}

/** Cuts `text` into closed blocks and the open tail. `closed.join("") + open === text`. */
export function splitBlocks(text: string): Blocks {
  const lines = text.split("\n")
  const closed: string[] = []
  let current = ""
  let fence: string | undefined
  let i = 0
  const push = (line: string, last: boolean) => (current += last ? line : `${line}\n`)
  for (; i < lines.length; i++) {
    const line = lines[i]!
    const last = i === lines.length - 1
    const marker = FENCE.exec(line)?.[1]
    if (marker) fence = fence === undefined ? marker : fence === marker ? undefined : fence
    push(line, last)
    if (fence !== undefined || line.trim() !== "" || last) continue
    // A blank line: a boundary unless the text goes on as part of a list or an indented continuation.
    let next = i + 1
    while (next < lines.length && lines[next]!.trim() === "") next++
    const following = lines[next]
    if (following === undefined) continue // the text ends in blank lines: nothing opens yet
    const continuing = LIST_ITEM.test(following) || /^\s+\S/.test(following)
    const inList = LIST_ITEM.test(current.trimEnd().split("\n").at(-1) ?? "") || /^\s+\S/.test(current.trimEnd().split("\n").at(-1) ?? "")
    if (continuing && inList) continue
    closed.push(current)
    current = ""
  }
  return { closed, open: current }
}
