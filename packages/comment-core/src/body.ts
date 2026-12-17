// The body of a comment: plain text, up to MAX_BODY characters, with mention tokens `@[person:ID]` and `@[agent:ID]`. The token
// carries the id, never a name: names change and two people can share one. The reader shows the name it looks up.
import { MAX_BODY, type MentionRef } from "@zorel/contracts/comments"

export const MENTION_TOKEN = /@\[(person|agent):([A-Za-z0-9_.-]{1,128})\]/g
export const MAX_MENTIONS = 20

export type BodyCheck = { readonly ok: true; readonly body: string; readonly mentions: ReadonlyArray<MentionRef> } | { readonly ok: false; readonly code: "body_invalid"; readonly message: string }

/** Every distinct mentioned person or agent, in the order of first appearance. */
export const mentionsOf = (body: string): MentionRef[] => {
  const seen = new Map<string, MentionRef>()
  for (const m of body.matchAll(MENTION_TOKEN)) {
    const ref: MentionRef = { kind: m[1] as MentionRef["kind"], id: m[2]! }
    seen.set(`${ref.kind}:${ref.id}`, ref)
  }
  return [...seen.values()]
}

// A control character (other than newline and tab) has no place in a comment: it would hide text from the person reading it.
const hasControl = (text: string) => {
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    if (c <= 0x08 || c === 0x0b || c === 0x0c || (c >= 0x0e && c <= 0x1f) || c === 0x7f) return true
  }
  return false
}

export const checkBody = (raw: unknown): BodyCheck => {
  if (typeof raw !== "string") return { ok: false, code: "body_invalid", message: "The comment must be text." }
  const body = raw.trim()
  if (!body) return { ok: false, code: "body_invalid", message: "The comment is empty." }
  if (body.length > MAX_BODY) return { ok: false, code: "body_invalid", message: `The comment is longer than ${MAX_BODY} characters.` }
  if (hasControl(body)) return { ok: false, code: "body_invalid", message: "The comment has characters that cannot be shown." }
  const mentions = mentionsOf(body)
  if (mentions.length > MAX_MENTIONS) return { ok: false, code: "body_invalid", message: `At most ${MAX_MENTIONS} people or agents can be mentioned in one comment.` }
  return { ok: true, body, mentions }
}

/** The text with every mention token replaced by `@name` (the lookup gives the name; an unknown id keeps `@id`). For snippets, logs and agents. */
export const plainBody = (body: string, nameOf: (ref: MentionRef) => string | undefined = () => undefined): string =>
  body.replace(MENTION_TOKEN, (_, kind: MentionRef["kind"], id: string) => `@${nameOf({ kind, id }) ?? id}`)
