// One row of the timeline, by its kind: a lookup table, not a chain of conditions.
import type { ReactElement } from "react"
import { useChatCtx } from "../chat-context"
import { isStop, noteText, type Row } from "../model/rules"
import { CreatedRow, CreatingRow, IntroRow, ProposalRow } from "./builder-rows"
import { EmptyRow, MemoryRow, SummaryRow } from "./misc-rows"
import { LiveReply } from "./live-reply"
import { Separator } from "./reply-frame"
import { ReplyRow } from "./reply-row"
import { ContinueCard } from "./trace-row"
import { UserMessage } from "./user-message"

function NoteRow({ index }: { index: number }) {
  const ctx = useChatCtx()
  const note = ctx.chat.notes[index]
  if (!note) return null
  const text = noteText(note, ctx.names)
  if (note.kind === "remembered") return null
  return isStop(note) ? <ContinueCard index={index} reason={text} /> : <Separator text={text} />
}

function MessageRow({ index }: { index: number }) {
  const ctx = useChatCtx()
  const message = ctx.chat.messages[index]
  if (!message) return null
  return message.role === "user" ? <UserMessage message={message} /> : <ReplyRow index={index} />
}

function MemoryOf({ id }: { id: string }) {
  const memory = useChatCtx().memories.find((x) => x.id === id)
  return memory ? <MemoryRow memory={memory} /> : null
}

const DRAW: { [K in Row["kind"]]: (row: Extract<Row, { kind: K }>, loaded: boolean) => ReactElement | null } = {
  message: (row) => <MessageRow index={row.index} />,
  note: (row) => <NoteRow index={row.index} />,
  memory: (row) => <MemoryOf id={row.id} />,
  live: (row) => <LiveReply turnId={row.turnId} />,
  summary: () => <SummaryRow />,
  empty: (_, loaded) => <EmptyRow loaded={loaded} />,
  intro: () => <IntroRow />,
  proposal: () => <ProposalRow />,
  creating: () => <CreatingRow />,
  created: () => <CreatedRow />
}

export function TimelineRow({ row, loaded }: { row: Row; loaded: boolean }) {
  return (DRAW[row.kind] as (row: Row, loaded: boolean) => ReactElement | null)(row, loaded)
}
