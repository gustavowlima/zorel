// The name a document with no name of its own shows: its first heading, else its first line of text. Pure: the list, the
// shell and the rename box all ask this one function, so they agree. It never replaces a name a person typed.

export const TITLE_MAX = 80

const clean = (line: string) =>
  line
    .replace(/&#32;/g, " ") // how the writer keeps a space at the edge of a line
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<\/?[a-z][^>]*>/gi, "") // inline tags the document writes (underline, colour spans) are not words
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s*(?:#{1,6}\s+|>\s*|(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)/, "")
    .replace(/[*_`~]/g, "")
    .replace(/\s+/g, " ")
    .trim()

const skip = (line: string) => /^```|^---+$|^\s*\|?[\s:|-]+\|?\s*$/.test(line.trim())

/** The title a Markdown text suggests ("" when it has no words): the first heading, else the first line, cut at TITLE_MAX. */
export function titleOfMarkdown(markdown: string): string {
  const lines = markdown.split("\n").filter((line) => !skip(line))
  const heading = lines.find((line) => /^\s*#{1,6}\s+\S/.test(line))
  const text = [heading, ...lines].map((line) => (line === undefined ? "" : clean(line))).find((line) => line !== "") ?? ""
  return text.length <= TITLE_MAX ? text : `${text.slice(0, TITLE_MAX - 1).trimEnd()}…`
}

/** What to show for a document: the stored name, unless it is still one of the placeholders it was made with and the text suggests a better one. */
export function shownTitle(stored: string, markdown: string, placeholders: readonly string[]): string {
  return placeholders.includes(stored.trim()) ? titleOfMarkdown(markdown) || stored : stored
}
