// What a comment pin shows when the pointer rests on it: who said it, when, and the text, in a small card beside the pin (no click
// needed; the full thread is in the comments panel). Read-only and out of the pointer's way.
import type { Thread } from "@zorel/client"
import { formatAge } from "@zorel/i18n"
import { AgentFace, FloatingPanel, PersonAvatar } from "@zorel/ui"
import { MentionBody } from "../../comments/mention-body"
import type { Who } from "../../shell/use-who"

export function PinPreview({ thread, number, at, find }: { thread: Thread; number?: number | undefined; at: { x: number; y: number }; find: (kind: "person" | "agent", id: string) => Who }) {
  const first = thread.comments[0]
  if (!first) return null
  const who = find(first.author.kind, first.author.id)
  const replies = thread.comments.length - 1
  return (
    <FloatingPanel
      anchor={at}
      placement="right-start"
      gap={16}
      bare
      className="pointer-events-none w-72 max-w-[80vw] flex-col gap-1.5 rounded-menu border border-border-floating bg-float p-3 shadow-float"
      role="tooltip"
    >
      <div className="flex items-center gap-2">
        {number !== undefined && <span className="flex-none text-label text-fg-dim tabular-nums">#{number}</span>}
        {first.author.kind === "agent" ? <AgentFace name={who.name} color={who.color} size={24} /> : <PersonAvatar name={who.name} color={who.color} size={24} />}
        <span className="min-w-0 truncate text-small font-semibold">{who.name}</span>
        <time className="flex-none text-label text-fg-dim" dateTime={new Date(first.createdAt).toISOString()}>{formatAge(first.createdAt)}</time>
      </div>
      <div className="line-clamp-4 text-small text-fg-secondary"><MentionBody body={first.body} find={find} /></div>
      {replies > 0 && <span className="text-label text-fg-dim">+{replies}</span>}
    </FloatingPanel>
  )
}
