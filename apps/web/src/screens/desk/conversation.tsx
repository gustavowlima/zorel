// One customer's conversation: what was said, the person's notes to the agent among it, the agent's request where its message would go,
// and the box. The agent's own chat gives the notes and whether it is at work; WhatsApp's messages come from the server.
import type { WhatsAppConversation, WhatsAppNumber } from "@zorel/client"
import { formatDay, formatTime, t } from "@zorel/i18n"
import { PanelRight } from "@zorel/icons"
import { Button, IconButton, Note, Presence } from "@zorel/ui"
import { Fragment, useEffect, useMemo, useState } from "react"
import { useNavigate } from "react-router"
import { Loaded } from "../../components/loaded"
import { engine } from "../../engine"
import { agentName } from "../../shell/labels"
import { paths } from "../../shell/navigation"
import { usePhone } from "../../shell/phone-nav"
import { useShell } from "../../shell/store"
import { TopBar } from "../../shell/top-bar"
import { useResource } from "../../state/resource"
import { useChatLog } from "../chat/use-chat-log"
import { ApprovalCard } from "../inbox/approval-card"
import { Bubble, ChannelMark, NotesCard } from "./bubble"
import { Details } from "./details"
import { m } from "./messages"
import { opensTo, ReplyBox, type To } from "./reply-box"
import { channelOf, nameOf, type Note as AgentNote, notesOf, sameDay, timeline } from "./rules"

const NO_NOTES: AgentNote[] = []

/** The agent's side of the conversation: it exists only once the agent has a chat for it. */
function useAgentSide(chatId: string) {
  const { chat } = useChatLog(chatId)
  return { notes: useMemo(() => notesOf(chat.messages), [chat.messages]), working: chat.pending > 0 || chat.lives.length > 0 }
}

interface ConversationProps { conversation: WhatsAppConversation; number: WhatsAppNumber; onChanged: () => void }

export function Conversation(props: ConversationProps) {
  return props.conversation.chatId ? <WithAgent key={props.conversation.chatId} {...props} chatId={props.conversation.chatId} /> : <Talk {...props} notes={NO_NOTES} working={false} />
}
const WithAgent = ({ chatId, ...props }: ConversationProps & { chatId: string }) => <Talk {...props} {...useAgentSide(chatId)} />

function Talk({ conversation: c, number, onChanged, notes, working }: ConversationProps & { notes: AgentNote[]; working: boolean }) {
  const { agents, approvals, reloadApprovals } = useShell()
  const navigate = useNavigate()
  const phone = usePhone()
  const [details, setDetails] = useState(false)
  const [problem, setProblem] = useState<string>()
  const messages = useResource(() => engine.whatsapp.messages(c.id), ["whatsapp"], `whatsapp:${c.id}`)
  const [name, agent] = [nameOf(c), agentName(agents, c.agentId)]
  const paused = c.pausedUntil !== null && c.pausedUntil > Date.now() ? formatTime(c.pausedUntil) : undefined
  // Only the person changes it: a pause that starts or ends by itself (an answer from the phone) must not turn the box under their words.
  const [chosen, setChosen] = useState<To>(() => opensTo(c, paused !== undefined))
  const to = c.chatId ? chosen : "contact"
  const asks = approvals.filter((a) => a.chatId === c.chatId)
  const offline = number.state !== "connected"

  useEffect(() => {
    if (c.unread > 0) engine.whatsapp.seen(c.id).catch((e: unknown) => console.warn("the conversation stays unread", e))
  }, [c.id, c.unread])

  const change = (run: Promise<unknown>) => run.then(() => (setProblem(undefined), onChanged()), (e: Error) => (console.warn("whatsapp", e), setProblem(m("couldnt"))))
  const decide = (id: string, outcome: "approved" | "always" | "denied", reason?: string) =>
    engine.approvals.decide(id, outcome, reason, approvals.find((a) => a.id === id)?.actionHash).then(
      () => (setProblem(undefined), reloadApprovals()),
      (e: Error) => setProblem(engine.chats.isAdminsOnly(e) ? t("agent.perm.adminsOnly") : m("couldnt"))
    )

  // With its request open the agent waits, and would read a note only after that message went: the note is the no, with what to change.
  const guide = (text: string) => {
    const open = asks[0]
    return open ? engine.approvals.decide(open.id, "denied", text, open.actionHash).then(reloadApprovals) : engine.chats.send(c.chatId!, { text })
  }

  const state = paused ? m("yours", { time: paused }) : m(c.alone ? "alone" : "asks", { agent })
  // To the agent at once, to the contact only once the agent has stopped: what is typed in between is never sent outside.
  const turn = (next: To) => {
    if (next === "agent") setChosen(next)
    void change(next === "agent" ? engine.whatsapp.handBack(c.id) : engine.whatsapp.takeOver(c.id).then(() => setChosen(next)))
  }
  return (
    <div className="flex h-full min-h-0">
      <TopBar title={name} sub={`${channelOf(number)} · ${state}`} {...(phone && { back: { label: m("back"), onPress: () => navigate(paths.desk()) } })}>
        <span className="mr-auto flex min-w-0 items-center gap-1.5 pl-2 text-small text-fg-muted phone:hidden"><ChannelMark size={14} /><span className="truncate">{channelOf(number)} · {state}</span></span>
        <IconButton icon={PanelRight} size="sm" label={m("details")} aria-pressed={details} onPress={() => setDetails((on) => !on)} />
      </TopBar>
      <section className="flex min-w-0 flex-1 flex-col" aria-label={name}>
        {/* Reversed, the list stays at its end by itself: as it opens, as messages come and as the box grows. */}
        <div className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto overscroll-contain">
          <div className="mx-auto mb-auto flex w-full max-w-(--chat-w) flex-col gap-2.5 px-6 py-5 phone:px-3">
            <Loaded resource={messages.state} reload={messages.reload}>
              {(all) => {
                const entries = timeline(all, notes)
                if (entries.length === 0) return <p className="m-0 py-10 text-center text-small text-fg-muted">{m("empty")}</p>
                return entries.map((e, i) => (
                  <Fragment key={e.key}>
                    {(i === 0 || !sameDay(entries[i - 1]!.at, e.at)) && <span className="self-center py-1 text-small text-fg-dim first-letter:uppercase inline-block">{formatDay(e.at)}</span>}
                    {e.kind === "message" ? <Bubble conversationId={c.id} message={e.message} signed={e.signed} agents={agents} onHear={(id) => engine.whatsapp.hear(c.id, id).then(messages.reload)} /> : <NotesCard notes={e.notes} agents={agents} agentId={c.agentId} />}
                  </Fragment>
                ))
              }}
            </Loaded>
            {/* Where its message would go: our side. */}
            {asks.map((a, i) => <div key={a.id} className="w-full max-w-150 self-end"><ApprovalCard approval={a} agents={agents} onDecide={decide} focus={i === 0} who /></div>)}
            {working && asks.length === 0 && <p className="m-0 text-small text-fg-muted" role="status">{m("working", { agent })}</p>}
            {paused && to === "agent" && (
              <div className="flex flex-wrap items-center justify-center gap-2 py-1 text-small text-fg-muted">
                {m("paused", { agent, time: paused })}
                <Button size="sm" variant="ghost" onPress={() => turn("agent")}>{m("handBackNow")}</Button>
              </div>
            )}
          </div>
        </div>
        <div className="mx-auto flex w-full max-w-(--chat-w) flex-none flex-col gap-2 px-6 pb-(--inset-card) phone:px-3">
          {offline && <Note tone="warning">{m("offline", { number: number.name })} <Button size="sm" onPress={() => navigate(paths.connectors)}>{m("openNumbers")}</Button></Note>}
          {problem && <Note tone="danger">{problem}</Note>}
          <ReplyBox key={c.id} conversation={c} to={to} onTurn={c.chatId ? turn : undefined} name={name} agent={agent} offline={offline} asking={asks.length > 0} onGuide={guide} onSent={() => (messages.reload(), onChanged())} />
        </div>
      </section>
      <Presence show={details}><Details conversation={c} number={number} onChanged={onChanged} onClose={() => setDetails(false)} /></Presence>
    </div>
  )
}
