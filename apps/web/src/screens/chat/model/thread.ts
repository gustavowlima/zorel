// What a reply's thread of work holds and says: which pieces of its text are asides of the work (not the answer), and the
// results a step's output states. Pure, so each is tested alone.

const ASIDE_CHARS = 400
/** A heading, a list, a table or a code block: something to read, not a remark made on the way. */
const BLOCK = /```|~~~|^\s*(#{1,6}\s|\||[-*+]\s|\d+[.)]\s)/m

/** A short plain remark ("Let me look."). Written before more words, it belongs to the work, not to the answer. */
export const isAside = (text: string): boolean => text.trim().length <= ASIDE_CHARS && !BLOCK.test(text)

const TEST_RUN = /\b(tests?|vitest|jest|pytest|spec)\b/i
const last = (text: string, pattern: RegExp): number | undefined => {
  const found = [...text.matchAll(pattern)].at(-1)?.[1]
  return found === undefined ? undefined : Number(found)
}

/** How many tests a test run says passed and failed; nothing for another command, or when its output doesn't say. */
export function testCounts(command: string, output: string): { passed?: number | undefined; failed?: number | undefined } {
  if (!TEST_RUN.test(command)) return {}
  return { passed: last(output, /(\d+)\s+(?:tests?\s+)?pass(?:ed|ing)?\b/gi), failed: last(output, /(\d+)\s+(?:tests?\s+)?fail(?:ed|ing|ures?)?\b/gi) }
}
