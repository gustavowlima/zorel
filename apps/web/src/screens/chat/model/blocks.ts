// A streaming-safe Markdown block reader (the web's zorel-markdown `Stream`): the text is cut into top-level blocks at
// blank lines outside a code fence, so a finished block is rendered once and only the open one (the tail) is read again
// as the reply grows. A blank line inside a list does not end it, and an unclosed fence stays one open block.

const LIST_ITEM = /^\s*([-*+]|\d+[.)])\s/
// CommonMark fences: up to 3 spaces, then 3+ backticks or tildes. An opening fence may carry an info string (never a
// backtick after backticks); a closing one is the same character, at least as long, then only spaces. So a longer outer
// fence holds shorter ones, and "```ts" inside a block never closes it.
const OPEN_FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/
const CLOSE_FENCE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/

/** The fence open after `line`: `fence` is the one open before it (undefined: none). */
export function fenceAfter(fence: string | undefined, line: string): string | undefined {
  if (fence === undefined) {
    const m = OPEN_FENCE.exec(line)
    return m && !(m[1]!.startsWith("`") && m[2]!.includes("`")) ? m[1] : undefined
  }
  const m = CLOSE_FENCE.exec(line)
  return m && m[1]![0] === fence[0] && m[1]!.length >= fence.length ? undefined : fence
}

// A link reference or footnote definition line ("[1]: https://…", "[^note]: text"), outside code.
const DEFINITION = /^ {0,3}(\[[^\]]+\]:\s*\S.*)$/

/** The link reference and footnote definitions of `blocks` (one line each, code left out), so each block, parsed on its
 * own, can resolve `[text][1]` and `[^1]` defined in another one. "" when there are none. */
export function definitions(blocks: ReadonlyArray<string>): string {
  const found: string[] = []
  for (const block of blocks) {
    let fence: string | undefined
    for (const line of block.split("\n")) {
      const def = fence === undefined ? DEFINITION.exec(line)?.[1] : undefined
      fence = fenceAfter(fence, line)
      if (def && fence === undefined) found.push(def)
    }
  }
  return found.join("\n")
}

/** Whether `block` ends inside a code fence (text appended to it would be code). */
export const endsInFence = (block: string) => block.split("\n").reduce<string | undefined>(fenceAfter, undefined) !== undefined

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
    fence = fenceAfter(fence, line)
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
