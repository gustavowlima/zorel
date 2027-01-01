// One message, as in WhatsApp: the contact's at the left, ours at the right under the name of who wrote it. And the notes between the person
// and the agent: an outlined card with a lock, so they never pass for something the contact can see.
import type { WhatsAppConversation, WhatsAppMessage } from "@zorel/client"
import { formatTime } from "@zorel/i18n"
import { Check, Checks, Clock, FileIcon, FileImage, Lock, Mic, People, Smartphone, Warning, type ZIcon } from "@zorel/icons"
import { AgentFace, PersonAvatar, cx } from "@zorel/ui"
import { publicUrl } from "../../components/logo-tile"
import { agentName } from "../../shell/labels"
import type { Agent } from "../../shell/types"
import { m } from "./messages"
import { nameOf, type Note } from "./rules"
import { VoiceMessage } from "./voice"

const STATE: Record<Exclude<WhatsAppMessage["state"], "received">, { icon: ZIcon; tone: string }> = {
  sending: { icon: Clock, tone: "text-fg-dim" },
  sent: { icon: Check, tone: "text-fg-dim" },
  delivered: { icon: Checks, tone: "text-fg-dim" },
  read: { icon: Checks, tone: "text-accent-text" },
  failed: { icon: Warning, tone: "text-danger" },
  unconfirmed: { icon: Warning, tone: "text-warning" }
}
/** How far a message of ours got: a mark, and its word for who can't see it. */
export function Ticks({ state }: { state: WhatsAppMessage["state"] }) {
  if (state === "received") return null
  const { icon: Icon, tone } = STATE[state]
  return <span className={cx("inline-flex flex-none", tone)} role="img" aria-label={m(state)} title={m(state)}><Icon size={14} aria-hidden /></span>
}

const NOT_TEXT: Partial<Record<WhatsAppMessage["kind"], ZIcon>> = { image: FileImage, sticker: FileImage, voice: Mic, audio: Mic, contact: People }

export function Face({ agents, id, size }: { agents: readonly Agent[]; id: string | null; size: number }) {
  const at = agents.findIndex((a) => a.id === id)
  return <AgentFace name={agentName(agents, id)} color={agents[at]?.color} position={Math.max(at, 0)} size={size} />
}

/** The contact's initials, always in the same colour, with the mark of the channel they write by. */
export const ContactFace = ({ conversation: c, size }: { conversation: WhatsAppConversation; size: number }) => (
  <span className="relative inline-flex flex-none">
    <PersonAvatar name={nameOf(c).replace(/^\+.*/, "#")} color={null} position={[...c.id].reduce((n, x) => n + x.charCodeAt(0), 0)} size={size} />
    <span className="absolute -right-1.5 -bottom-1.5 inline-flex rounded-full bg-frame p-0.5"><ChannelMark size={14} /></span>
  </span>
)

/** The channel's own mark. Its name is always written beside it, or on the row. */
export const ChannelMark = ({ size }: { size: number }) => <img src={publicUrl("brand/connectors/whatsapp.svg")} alt="" width={size} height={size} draggable={false} className="block flex-none" />

function Signature({ message: x, agents }: { message: WhatsAppMessage; agents: readonly Agent[] }) {
  const more = x.from === "phone" ? m("onPhone") : x.approved ? m("youApproved") : undefined
  return (
    <span className="flex items-center gap-1.5 text-small leading-small text-fg-muted">
      {x.from === "agent" && <Face agents={agents} id={x.agentId} size={16} />}
      <span>{x.from === "agent" ? agentName(agents, x.agentId) : m("you")}{more && <span className="text-fg-dim"> · {more}</span>}</span>
      {x.from === "phone" && <Smartphone size={14} aria-hidden className="text-fg-dim" />}
    </span>
  )
}

interface BubbleProps { conversationId: string; message: WhatsAppMessage; signed: boolean; agents: readonly Agent[]; onHear: (id: string) => Promise<unknown> }

export function Bubble({ conversationId, message: x, signed, agents, onHear }: BubbleProps) {
  const ours = x.from !== "contact"
  const Kind = x.kind === "text" ? undefined : (NOT_TEXT[x.kind] ?? FileIcon)
  const sent = <span className="flex items-center gap-1 text-label leading-label text-fg-dim tabular-nums">{formatTime(x.at, x.at)}<Ticks state={x.state} /></span>
  const wrong = x.state === "failed" || x.state === "unconfirmed"
  return (
    <div className={cx("flex max-w-[78%] flex-col gap-1 phone:max-w-[88%]", ours ? "items-end self-end" : "items-start self-start")}>
      {signed && <Signature message={x} agents={agents} />}
      <div className={cx("max-w-full rounded-bubble px-3.5 py-2 text-body leading-body text-fg select-text", ours ? "rounded-tr-tag bg-raised" : "rounded-tl-tag border border-border bg-surface")}>
        {x.audio ? <VoiceMessage conversationId={conversationId} message={x} audio={x.audio} end={sent} onHear={onHear} /> : <>
        {Kind && (
          <span className="flex items-center gap-2 text-fg-secondary">
            <Kind size={16} aria-hidden className="flex-none text-fg-muted" />
            {m(x.kind as Exclude<WhatsAppMessage["kind"], "text">)}
            {!ours && <span className="text-small text-fg-dim">{m("onThePhone")}</span>}
          </span>
        )}
        {x.text && <span className="whitespace-pre-wrap wrap-anywhere">{x.text}</span>}
        {/* Beside the last word where there is room, under it where there isn't. */}
        <span className="float-right mt-1 ml-3">{sent}</span>
        </>}
      </div>
      {wrong && <span className={cx("text-small leading-small", x.state === "failed" ? "text-danger" : "text-warning")}>{m(x.state as "failed" | "unconfirmed")}</span>}
    </div>
  )
}

/** Quieter than the conversation with the contact, which leads. */
export function NotesCard({ notes, agents, agentId }: { notes: readonly Note[]; agents: readonly Agent[]; agentId: string | null }) {
  const name = agentName(agents, agentId)
  return (
    <div className="flex flex-col gap-1.5 rounded-card border border-dashed border-border-strong px-3.5 py-2.5">
      <span className="flex items-center gap-1.5 text-small leading-small text-fg-muted"><Lock size={14} aria-hidden />{m("privateTo", { agent: name })}</span>
      {notes.map((n) => (
        <div key={n.key} className="flex items-baseline gap-3">
          <p className="m-0 min-w-0 flex-1 text-body-sm leading-body whitespace-pre-wrap text-fg-secondary select-text wrap-anywhere"><span className="font-medium text-fg">{n.by === "agent" ? name : m("you")}</span>{"  "}{n.text}</p>
          <span className="flex-none text-label text-fg-dim tabular-nums">{formatTime(n.at, n.at)}</span>
        </div>
      ))}
    </div>
  )
}
