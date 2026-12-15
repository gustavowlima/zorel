// A comment's body with its mention tokens (`@[person:ID]`) drawn as chips. The token carries the id; the chip shows the name
// the lookup gives, so a renamed person reads right and a person this computer cannot name reads as "Person".
import { MENTION_TOKEN } from "@zorel/comment-core"
import { artifactBytesPath } from "@zorel/client"
import type { Who } from "../shell/use-who"
import { AttachedPicture } from "./attached-picture"
import { IMAGE_LINE } from "./image-token"

export type Segment = { readonly text: string } | { readonly mention: { readonly kind: "person" | "agent"; readonly id: string } }

/** The body as plain text and mentions, in order. */
export function segments(body: string): Segment[] {
  const out: Segment[] = []
  let last = 0
  for (const match of body.matchAll(MENTION_TOKEN)) {
    if (match.index > last) out.push({ text: body.slice(last, match.index) })
    out.push({ mention: { kind: match[1] as "person" | "agent", id: match[2]! } })
    last = match.index + match[0].length
  }
  if (last < body.length) out.push({ text: body.slice(last) })
  return out
}

export function MentionBody({ body, find }: { body: string; find: (kind: "person" | "agent", id: string) => Who }) {
  // The pictures ride as trailing `!img:` lines; the rest is the text.
  const lines = body.split("\n")
  const pictures = lines.flatMap((line) => IMAGE_LINE.exec(line)?.[1] ?? [])
  if (pictures.length > 0) {
    const text = lines.filter((line) => !IMAGE_LINE.test(line)).join("\n").trim()
    return (
      <div className="flex flex-col gap-2">
        {text && <MentionBody body={text} find={find} />}
        {pictures.map((id) => <AttachedPicture key={id} id={id} />)}
      </div>
    )
  }
  return (
    <p className="m-0 pl-8 text-body leading-body wrap-anywhere whitespace-pre-wrap">
      {segments(body).map((part, i) =>
        "text" in part ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: the parts are a positional split of one string, with no id of their own.
          <span key={i}>{part.text}</span>
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: the parts are a positional split of one string, with no id of their own.
          <span key={i} className="rounded-tag bg-accent-soft px-1 text-accent-text" data-kind={part.mention.kind}>@{find(part.mention.kind, part.mention.id).name}</span>
        )
      )}
    </p>
  )
}
