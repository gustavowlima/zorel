// What a person asks of Zorel inside the call: aloud ("Zorel, send the report to Lucas") or in the Meet chat ("@zorel send the
// report to Lucas"). Both become an open action of the meeting, for the person to accept; nothing runs by itself.
const MAX = 300

const plain = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "")
// The speech model spells the name as it hears it.
const WAKE = /\b(?:zorel|zorrel|zoreu|zorele|sorel)\b[\s,.:;!?-]*/i

const tidy = (text: string) => text.replace(/\s+/g, " ").replace(/^[\s,.:;!?-]+/, "").trim().slice(0, MAX).trim()

/**
 * The words said after "Zorel" in a spoken line. `null`: the name was not said. `""`: it was said with nothing after it, so the
 * request is the next line (the caller waits for it).
 */
export function spokenCommand(line: string): string | null {
  const flat = plain(line)
  const at = WAKE.exec(flat)
  if (!at) return null
  // `plain` removes only marks, so the offsets of the original line are the same except for composed letters: cut the original by the same length.
  return tidy(line.slice(at.index + at[0].length))
}

/** A chat message that asks Zorel (mentions it with or without "@"): the request without the mention; null for any other message. */
export function chatCommand(message: string): string | null {
  const at = /(^|\s)@?zorel\b[\s,.:;!?-]*/i.exec(plain(message))
  if (!at) return null
  const request = tidy(`${message.slice(0, at.index)} ${message.slice(at.index + at[0].length)}`)
  return request === "" ? null : request
}

export interface ChatLine { readonly sender: string; readonly text: string }
const HEADER = /^(.{1,80}?)\s+(\d{1,2}:\d{2}(?:\s?[AaPp]\.?[Mm]\.?)?)$/
// The panel's own controls (the box and its send button) end its text: not part of any message.
const CONTROL = /^(send|send message|send a message|enviar mensagem|enviar uma mensagem)$/i
// A sender is a short name: a long line before a time is a note or a message, and then the sender is not shown (your own messages).
const nameLike = (row: string) => row.length <= 40 && !/[.!?:]$/.test(row)
const CLOCK = /^\d{1,2}:\d{2}(?:\s?[AaPp]\.?[Mm]\.?)?$/

/**
 * The messages in the text of Meet's chat panel: a sender and a time (on one line or on two), then the message's lines. What comes
 * before the first sender (the panel's own notes) is not a message.
 */
export function chatLines(panel: string): ChatLine[] {
  const rows = panel.split("\n").map((row) => row.trim()).filter((row) => row && !CONTROL.test(row))
  const found: { sender: string; text: string[] }[] = []
  for (const [i, row] of rows.entries()) {
    const joined = HEADER.exec(row)
    if (joined) { found.push({ sender: joined[1]!, text: [] }); continue }
    if (CLOCK.test(row) && i > 0 && found.at(-1)?.text.at(-1) === rows[i - 1]) {
      // a sender line that was taken as the previous message's text
      const sender = found.at(-1)!.text.pop()!
      found.push({ sender, text: [] })
      continue
    }
    if (CLOCK.test(row) && found.length === 0) { found.push({ sender: i > 0 && nameLike(rows[i - 1]!) ? rows[i - 1]! : "", text: [] }); continue }
    if (CLOCK.test(row)) { found.push({ sender: "", text: [] }); continue } // a later message with no sender shown
    found.at(-1)?.text.push(row)
  }
  return found.map((m) => ({ sender: m.sender, text: m.text.join("\n") })).filter((m) => m.text !== "")
}

/**
 * Whether a name seen in the call is the owner's: they share a name of at least 3 letters (accents and case ignored), so "Gustavo"
 * in Meet is "Gustavo Lima" in Zorel. A stranger who only types "@zorel" is not the owner.
 */
export function isOwnerName(owner: string, seen: string): boolean {
  const words = (name: string) => plain(name).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3)
  const mine = new Set(words(owner))
  // An e-mail's name is often written together ("gustavowlima"): a name of 4 letters or more found inside it counts too.
  const joined = [...mine].join("")
  return words(seen).some((w) => mine.has(w) || (w.length >= 4 && joined.includes(w)))
}

/** The most requests one meeting takes from the call: a flood of them is dropped, not stored. */
export const MAX_ASKED = 20
