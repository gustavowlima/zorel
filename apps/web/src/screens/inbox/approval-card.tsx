// An approval, a question or a routine's "Ask me" step as a card (GPUI screens/approval.rs). Shared by the inbox and the
// chat: `onDecide` sends the decision (the caller owns the engine call), `onOpenChat` adds "Open the chat" when given.
import { formatAge, t } from "@zorel/i18n"
import { AgentFace, Button, Card, Field, Collapse } from "@zorel/ui"
import { Check, ChevronDown, ChevronUp } from "lucide-react"
import { type ReactNode, useState } from "react"
import { agentName, chatTitle } from "../../shell/labels"
import { actionOf, approvalTitle, capitalized, contextLine, isAskMe, isConnect, isQuestion, optionsOf } from "../../shell/rules"
import { useShell } from "../../shell/store"
import { useNavigate } from "react-router"
// The card is drawn in the chat too: its styles come with it, not only with the Pendências screen.
import "./inbox.css"
import type { Approval } from "../../shell/types"

type Decide = (id: string, outcome: "approved" | "always" | "denied", reason?: string) => void

/** What the person has picked or typed for a question and not yet sent. */
export interface QuestionDraft {
  picked: string | null
  typed: string
}
const NO_DRAFT: QuestionDraft = { picked: null, typed: "" }

interface ApprovalCardProps {
  approval: Approval
  onDecide: Decide
  /** Adds "Open the chat" and the line saying where the request came from. */
  onOpenChat?: (chatId: string) => void
  /** The card in focus carries the solid Approve (only one per place). */
  focus?: boolean
  /** The agent's face on the card (the inbox shows it; a card inside its own chat does not). */
  face?: boolean
  /** A question's draft kept by the caller, keyed by the approval: a list that unmounts the card (a long chat) does not lose it. Without it the card keeps its own. */
  draft?: QuestionDraft | undefined
  onDraft?: (draft: QuestionDraft) => void
}

function useCardContext(a: Approval) {
  const { agents, chats, projects } = useShell()
  const index = agents.findIndex((g) => g.id === a.agentId)
  const chat = chats.find((c) => c.id === a.chatId)
  const project = projects.find((p) => p.id === chat?.projectId)
  return {
    agents,
    name: agentName(agents, a.agentId),
    face: <AgentFace name={agentName(agents, a.agentId)} color={agents[index]?.color} position={Math.max(index, 0)} size={32} />,
    context: contextLine(chat && t("inbox.card.inChat", { title: chatTitle(chat) }), project?.name, formatAge(a.createdAt))
  }
}

function Shell({ face, title, meta, children }: { face?: ReactNode; title: string; meta?: string; children: ReactNode }) {
  return (
    <Card className="ap-card">
      <div className="ap-head">
        {face}
        <div className="ap-who">
          <span className="ap-title">{title}</span>
          {meta && <span className="ap-meta">{meta}</span>}
        </div>
      </div>
      {children}
    </Card>
  )
}

function Decisions({ a, onDecide, focus, lead }: { a: Approval; onDecide: Decide; focus: boolean; lead?: ReactNode }) {
  return (
    <div className="ap-actions">
      {lead}
      <span className="ap-grow" />
      {a.alwaysKey !== null && (
        <Button variant="ghost" size="sm" aria-description={t("approval.allowAlwaysHint")} onPress={() => onDecide(a.id, "always")}>
          {t("approval.allowAlways")}
        </Button>
      )}
      <Button variant="secondary" size="sm" onPress={() => onDecide(a.id, "denied")}>{t("approval.deny")}</Button>
      <Button variant={focus ? "primary" : "secondary"} size="sm" onPress={() => onDecide(a.id, "approved")}>{t("approval.allow")}</Button>
    </div>
  )
}

/** What the agent wants to run: a command on one slim line, else the title and tool with the arguments to open. */
function Details({ a, name }: { a: Approval; name: string }) {
  const [open, setOpen] = useState(false)
  if (a.kind === "command") return <code className="ap-command">{(a.args || a.summary).slice(0, 2000)}</code>
  return (
    <div className="ap-details">
      <strong>{approvalTitle(a, name)}</strong>
      <span className="ap-meta">{a.tool}</span>
      <Button variant="ghost" size="sm" className="ap-toggle" aria-expanded={open} onPress={() => setOpen((o) => !o)}>
        {t("flows.form.args")}
        {open ? <ChevronUp size={14} aria-hidden /> : <ChevronDown size={14} aria-hidden />}
      </Button>
      <Collapse open={open}><pre className="ap-args">{a.args}</pre></Collapse>
    </div>
  )
}

function QuestionCard({ a, onDecide, onOpenChat, draft, onDraft }: { a: Approval; onDecide: Decide; onOpenChat?: (chatId: string) => void; draft?: QuestionDraft | undefined; onDraft?: (draft: QuestionDraft) => void }) {
  const { name } = useCardContext(a)
  const [own, setOwn] = useState(NO_DRAFT)
  const { picked, typed } = draft ?? own
  const edit = onDraft ?? setOwn
  const options = optionsOf(a)
  // A typed answer wins over a picked option; an empty one sends nothing.
  const text = typed.trim() || picked || ""
  const send = () => text && onDecide(a.id, "approved", text)
  return (
    <section className="ap-ask" aria-label={t("question.label", { agent: name })}>
      <div className="ap-ask-body">
        <p className="ap-ask-question">{a.summary}</p>
        {options.length > 0 && (
          // Real radios, one group per question: one Tab stop, the arrows move the choice. The input is invisible; its mark is drawn beside it.
          <div className="ap-ask-options" role="radiogroup" aria-label={a.summary}>
            {options.map((o) => (
              <label key={o} className="ap-ask-option">
                <input type="radio" className="ap-ask-radio-input" name={`ask-${a.id}`} value={o} checked={picked === o} onChange={() => edit({ picked: o, typed: "" })} />
                <span className="ap-ask-radio" aria-hidden>{picked === o ? <Check size={12} strokeWidth={2.4} /> : null}</span>
                {o}
              </label>
            ))}
          </div>
        )}
        <label className="ap-ask-own">
          <span>{options.length > 0 ? t("question.other") : t("question.answer")}</span>
          <input
            className="ap-ask-input"
            data-ask-id={a.id}
            value={typed}
            placeholder={t("question.placeholder")}
            aria-label={t("question.answer")}
            onChange={(e) => edit({ picked: e.target.value ? null : picked, typed: e.target.value })}
            onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && (e.preventDefault(), send())}
          />
        </label>
      </div>
      <div className="ap-ask-foot">
        {onOpenChat && <Button variant="ghost" size="sm" onPress={() => onOpenChat(a.chatId)}>{t("inbox.openChat")}</Button>}
        <span className="ap-grow" />
        <Button variant="ghost" size="sm" onPress={() => onDecide(a.id, "denied")}>{t("question.skip")}</Button>
        <Button variant="primary" size="sm" isDisabled={text === ""} onPress={send}>{t("question.send")}</Button>
      </div>
    </section>
  )
}

/** A routine's "Ask me" step: approve the text the next steps get, or edit it first. */
function AskCard({ a, onDecide, onOpenChat, face }: { a: Approval; onDecide: Decide; onOpenChat?: (chatId: string) => void; face: boolean }) {
  const ctx = useCardContext(a)
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState("")
  const args = a.args.slice(0, 2000)
  return (
    <Shell face={face ? ctx.face : undefined} title={ctx.name} meta={onOpenChat ? ctx.context : undefined}>
      {editing ? <Field label={t("flows.ask.edit")} multiline value={text} onChange={setText} autoFocus /> : <pre className="ap-args">{args}</pre>}
      {editing ? (
        <div className="ap-actions">
          <span className="ap-grow" />
          <Button variant="ghost" size="sm" onPress={() => setEditing(false)}>{t("common.cancel")}</Button>
          <Button variant="primary" size="sm" isDisabled={text.trim() === ""} onPress={() => (setEditing(false), onDecide(a.id, "approved", text.trim()))}>
            {t("flows.ask.approveEdited")}
          </Button>
        </div>
      ) : (
        <Decisions
          a={a}
          onDecide={onDecide}
          focus
          lead={
            <>
              {onOpenChat && <Button variant="ghost" size="sm" onPress={() => onOpenChat(a.chatId)}>{t("inbox.openChat")}</Button>}
              <Button variant="ghost" size="sm" onPress={() => (setText(args), setEditing(true))}>{t("flows.ask.edit")}</Button>
            </>
          }
        />
      )}
    </Shell>
  )
}

/** A service to connect: an inbox row like the others (who, where), the service's tile and name, Ignore / Connect. */
function ConnectApproval({ a, onDecide, onOpenChat }: { a: Approval; onDecide: ApprovalCardProps["onDecide"]; onOpenChat?: (chatId: string) => void }) {
  const ctx = useCardContext(a)
  const navigate = useNavigate()
  return (
    <Shell face={ctx.face} title={t("chat.connect.asks", { agent: ctx.name, name: a.summary })} meta={onOpenChat ? ctx.context : undefined}>
      <div className="ap-actions">
        {onOpenChat && <Button variant="ghost" size="sm" onPress={() => onOpenChat(a.chatId)}>{t("inbox.openChat")}</Button>}
        <span className="ap-grow" />
        <Button variant="secondary" size="sm" onPress={() => onDecide(a.id, "denied")}>{t("chat.connect.ignore")}</Button>
        <Button variant="primary" size="sm" onPress={() => (onDecide(a.id, "approved"), navigate("/settings/connectors"))}>{t("chat.connect.connect")}</Button>
      </div>
    </Shell>
  )
}

export function ApprovalCard({ approval: a, onDecide, onOpenChat, focus = true, face = true, draft, onDraft }: ApprovalCardProps) {
  const ctx = useCardContext(a)
  if (isAskMe(a)) return <AskCard a={a} onDecide={onDecide} onOpenChat={onOpenChat} face={face} />
  if (isQuestion(a)) return <QuestionCard a={a} onDecide={onDecide} onOpenChat={onOpenChat} draft={draft} {...(onDraft ? { onDraft } : {})} />
  if (isConnect(a)) return <ConnectApproval a={a} onDecide={onDecide} onOpenChat={onOpenChat} />
  // With "Open the chat" the card says where it came from: the action first, who and where under it.
  const action = onOpenChat && !a.proposal && a.title ? capitalized(actionOf(a.title)) : undefined
  const head = action ?? ctx.name
  const meta = onOpenChat ? (action ? `${ctx.name} · ${ctx.context}` : ctx.context) : undefined
  const folder = a.consequence ? capitalized(actionOf(a.consequence)) : a.cwd ? t("approval.folder", { path: a.cwd }) : undefined
  return (
    <Shell face={face ? ctx.face : undefined} title={head} meta={meta}>
      <Details a={a} name={ctx.name} />
      {folder && <span className="ap-meta">{folder}</span>}
      <Decisions a={a} onDecide={onDecide} focus={focus} lead={onOpenChat && <Button variant="ghost" size="sm" onPress={() => onOpenChat(a.chatId)}>{t("inbox.openChat")}</Button>} />
    </Shell>
  )
}
