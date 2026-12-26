// Answering one message: what is sent opens with that message's first words as a one-line Markdown quote, so the agent and
// every client read what the answer is about, with nothing new to store. The chat shows the quote as a card in the bubble.
export interface Quote {
  /** Who wrote it; undefined: the person who now quotes their own message. */
  who: string | undefined
  text: string
}

const MAX = 200
const QUOTED = /^> (?:\*\*([^*\n]+):\*\* )?([^\n]+)\n\n([\s\S]*)$/

/** A message in one plain line. Its "@" and "$" go: a quote must not call an agent or a skill. */
function plain(message: string): string {
  const { text } = readQuote(message)
  const words = text.replace(/```[\s\S]*?(```|$)/g, " ").trim() || text.replace(/```\w*/g, " ")
  return words
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s*(?:#{1,6}|>|[-*+]|\d+\.)\s+/gm, "")
    .replace(/\*\*|`/g, "")
    .replace(/(?<![\p{L}\p{N}_.-])@(?=[\p{L}\p{N}])|\$(?=\p{L})/gu, "")
    .replace(/\s+/g, " ")
    .trim()
}

/** The first words of a message, or of one of its bubbles. */
export function excerpt(message: string): string {
  const line = plain(message)
  const letters = [...line]
  return letters.length > MAX ? `${letters.slice(0, MAX).join("").trimEnd()}…` : line
}

/** Whether the quote was taken from this message. */
export const isFrom = (quote: Quote, message: string): boolean => plain(message).includes(quote.text.replace(/…$/, ""))

export const withQuote = (quote: Quote, text: string): string => `> ${quote.who ? `**${quote.who.replace(/\*/g, "")}:** ` : ""}${quote.text}\n\n${text}`

/** A sent text back in its two parts. A longer quote someone typed by hand stays in the text, where it shows whole. */
export function readQuote(message: string): { quote?: Quote; text: string } {
  const found = QUOTED.exec(message)
  if (!found || [...found[2]!].length > MAX + 1) return { text: message }
  return { quote: { who: found[1], text: found[2]! }, text: found[3]! }
}
