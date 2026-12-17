// Collapsible sections in the snapshot (rich mode): `<details><summary>…</summary>…</details>` read from the HTML blocks the
// Markdown reader leaves as raw source. An allow-list, as in rich.ts: only this exact shape is read (no attributes, so the
// open state stays out of the document: it is per person); any other HTML block stays source.
import type { Block, Run } from "./markdown"

const OPEN = /^<details>\s*<summary>([\s\S]*?)<\/summary>\s*$/
const CLOSE = "</details>"

interface Frame {
  raw: Block
  summary: string
  blocks: Block[]
}

/** The summary text of an opening HTML block, or null when it is not one this module reads. */
export const summaryOf = (source: string): string | null => {
  const found = OPEN.exec(source.trim())
  return found && !found[1]!.includes("<") ? found[1]!.trim() : null
}

/**
 * Folds the flat top-level blocks into `details` blocks: an opening block starts one, a `</details>` block ends it, the
 * blocks between are its body (nesting works). An opening with no end stays as the source it was, with its blocks after it.
 */
export function foldDetails(blocks: Block[], summaryRuns: (text: string) => Run[]): Block[] {
  const root: Block[] = []
  const stack: Frame[] = []
  const into = () => stack[stack.length - 1]?.blocks ?? root
  for (const each of blocks) {
    const summary = each.kind === "raw" ? summaryOf(each.source) : null
    if (each.kind === "raw" && summary !== null) stack.push({ raw: each, summary, blocks: [] })
    else if (each.kind === "raw" && each.source.trim() === CLOSE && stack.length) {
      const frame = stack.pop()!
      into().push({ kind: "details", summary: summaryRuns(frame.summary), blocks: frame.blocks })
    } else into().push(each)
  }
  // Unclosed openings are put back as written.
  while (stack.length) {
    const frame = stack.pop()!
    into().push(frame.raw, ...frame.blocks)
  }
  return root
}
