// One row of the timeline, by its kind: a lookup table, not a chain of conditions.
import { proposalOf } from "@zorel/client"
import type { ReactElement } from "react"
import { useChatCtx } from "../chat-context"
import { isStop, noteText, type Row } from "../model/rules"
import { HandOffRow } from "./handoff-row"
import { ProposalRow } from "./proposal-row"
import { RequestCard } from "./request-card"
import { EmptyRow, MemoryRow, SummaryRow } from "./misc-rows"
import { LiveReply } from "./live-reply"
import { Separator } from "./reply-frame"
import { ReplyRow } from "./reply-row"
import { ContinueCard } from "./trace-row"
import { UserMessage } from "./user-message"
import { WaitRow } from "./wait-row"
import { WorkCard } from "./work-card"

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

/** On the replies' text column, where the words that split the request are. */
function WorkRow({ id }: { id: string }) {
  const work = useChatCtx().works.find((w) => w.id === id)
  return work ? <div className="max-w-205 pl-11 phone:pl-0"><WorkCard work={work} /></div> : null
}

function WaitOf({ id }: { id: string }) {
  const wait = useChatCtx().waits.find((w) => w.id === id)
  return wait ? <WaitRow wait={wait} /> : null
}

/** A request whose turn is not on screen (its reply shows the card itself): alone, on the replies' margin. */
function RequestRow({ id }: { id: string }) {
  const { approvals } = useChatCtx().chat
  const approval = approvals.find((a) => a.id === id)
  if (!approval) return null
  return <div className="flex max-w-205 flex-col pl-11 phone:pl-0">{proposalOf(approvals)?.id === id ? <ProposalRow /> : <RequestCard approval={approval} />}</div>
}

const DRAW: { [K in Row["kind"]]: (row: Extract<Row, { kind: K }>, loaded: boolean) => ReactElement | null } = {
  message: (row) => <MessageRow index={row.index} />,
  note: (row) => <NoteRow index={row.index} />,
  memory: (row) => <MemoryOf id={row.id} />,
  handoff: (row) => <HandOffRow id={row.id} />,
  work: (row) => <WorkRow id={row.id} />,
  wait: (row) => <WaitOf id={row.id} />,
  live: (row) => <LiveReply turnId={row.turnId} />,
  summary: () => <SummaryRow />,
  empty: (_, loaded) => <EmptyRow loaded={loaded} />,
  request: (row) => <RequestRow id={row.id} />
}

export function TimelineRow({ row, loaded }: { row: Row; loaded: boolean }) {
  return (DRAW[row.kind] as (row: Row, loaded: boolean) => ReactElement | null)(row, loaded)
}
