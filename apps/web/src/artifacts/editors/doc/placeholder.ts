// The quiet hint on the empty block under the caret (Tiptap's Placeholder, asked through a table by node type): "Type '/' for
// commands" on a paragraph, "Heading 1/2/3" on a heading, nothing in a table cell or a code block. It is a decoration: it is
// never in the document and never in the Markdown snapshot. A read-only editor shows none (the extension's own rule).
import { Placeholder } from "@tiptap/extensions"
import { m } from "./messages"

type Key = Parameters<typeof m>[0]
interface Where {
  readonly level: number
}

// A paragraph inside a table cell or a section's summary gets none: doc.css hides the hint there (the callback sees the node, not its parent).
const HEADINGS: Readonly<Record<number, Key>> = { 1: "placeholderH1", 2: "placeholderH2", 3: "placeholderH3" }

/** Node type -> the message for it, or null for none. A new block kind is a new row. */
export const HINTS: Readonly<Record<string, (where: Where) => Key | null>> = {
  paragraph: () => "placeholderBlock",
  heading: ({ level }) => HEADINGS[level] ?? null
}

export const hintFor = (type: string, where: Where): string => {
  const key = HINTS[type]?.(where)
  return key ? m(key) : ""
}

export const docPlaceholder = () =>
  Placeholder.configure({
    showOnlyCurrent: true,
    includeChildren: true,
    placeholder: ({ node }) => hintFor(node.type.name, { level: Number(node.attrs.level ?? 0) })
  })
