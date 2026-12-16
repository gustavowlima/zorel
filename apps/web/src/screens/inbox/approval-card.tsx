// An approval, a question or a routine's "Ask me" step as a card (GPUI screens/approval.rs). Shared by the inbox and the
// chat: `onDecide` sends the decision (the caller owns the engine call), `onOpenChat` adds "Open the chat" when given.
import { LoginRequestActions, siteName } from "../../components/vault/login-request"
import { formatAge, t } from "@zorel/i18n"
import { AgentFace, Button, Field, Collapse, cx } from "@zorel/ui"
import { Check, ChevronDown, ChevronUp } from "@zorel/icons"
import { type ReactNode, useState } from "react"
import { agentName, chatTitle } from "../../shell/labels"
import { actionOf, approvalTitle, capitalized, contextLine, isAskMe, isConnect, isLoginRequest, isQuestion, optionsOf } from "../../shell/rules"
import { useShell } from "../../shell/store"
import { useNavigate } from "react-router"
import { ApCard } from "./approval-parts"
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
  /** The card sits in a list (Notifications): flat, with small buttons. */
  list?: boolean
}

/** The block of text a card shows: a command or the arguments of a tool. */
const CODE = "rounded-block bg-code px-3.5 py-2.5 font-[family-name:ui-monospace,SF_Mono,Menlo,monospace] text-small break-words"
const ARGS = cx("m-0 max-h-60 w-full overflow-auto whitespace-pre-wrap", CODE)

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

function Shell({ face, title, meta, list, children }: { face?: ReactNode; title: string; meta?: string; list: boolean; children: ReactNode }) {
  return (
    <ApCard look={list ? "list" : "card"}>
      <ApCard.Head>
        {face}
        <ApCard.Who>
          <ApCard.Title>{title}</ApCard.Title>
          {meta && <ApCard.Meta>{meta}</ApCard.Meta>}
        </ApCard.Who>
      </ApCard.Head>
      {children}
    </ApCard>
  )
}

function Decisions({ a, onDecide, focus, lead, size }: { a: Approval; onDecide: Decide; focus: boolean; lead?: ReactNode; size: "xs" | "sm" }) {
  return (
    <ApCard.Actions>
      {lead}
      <span className="flex-1" />
      {a.alwaysKey !== null && (
        <Button variant="ghost" size={size} aria-description={t("approval.allowAlwaysHint")} onPress={() => onDecide(a.id, "always")}>
          {t("approval.allowAlways")}
        </Button>
      )}
      <Button variant="secondary" size={size} onPress={() => onDecide(a.id, "denied")}>{t("approval.deny")}</Button>
      <Button variant={focus ? "primary" : "secondary"} size={size} onPress={() => onDecide(a.id, "approved")}>{t("approval.allow")}</Button>
    </ApCard.Actions>
  )
}

/** What the agent wants to run: a command on one slim line, else the title and tool with the arguments to open. */
function Details({ a, name }: { a: Approval; name: string }) {
  const [open, setOpen] = useState(false)
  if (a.kind === "command") return <code className={cx("block", CODE)}>{(a.args || a.summary).slice(0, 2000)}</code>
  return (
    <div className="flex flex-col items-start gap-1">
      <strong>{approvalTitle(a, name)}</strong>
      <ApCard.Meta>{a.tool}</ApCard.Meta>
      <Button variant="ghost" size="sm" aria-expanded={open} onPress={() => setOpen((o) => !o)}>
        {t("flows.form.args")}
        {open ? <ChevronUp size={16} aria-hidden /> : <ChevronDown size={16} aria-hidden />}
      </Button>
      <Collapse open={open}><pre className={ARGS}>{a.args}</pre></Collapse>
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
    <section className="flex max-w-[560px] flex-col overflow-hidden rounded-card border border-border bg-surface" aria-label={t("question.label", { agent: name })}>
      <div className="flex flex-col gap-2.5 px-4 py-3.5">
        {/* ap-ask-question: kept as the hook the chat test finds the question by. */}
        <p className="ap-ask-question m-0 text-body-sm font-medium text-fg">{a.summary}</p>
        {options.length > 0 && (
          // Real radios, one group per question: one Tab stop, the arrows move the choice. The input is invisible; its mark is drawn beside it.
          <div className="flex flex-col gap-1" role="radiogroup" aria-label={a.summary}>
            {options.map((o) => (
              <label key={o} className="relative flex min-h-(--control-h-sm) cursor-default items-center gap-2.5 rounded-item border border-border bg-transparent px-2.5 py-1 text-left text-body-sm text-fg hover:bg-hover has-checked:border-accent-line has-checked:bg-accent-faint">
                <input type="radio" className="peer absolute inset-0 m-0 size-full cursor-[inherit] opacity-0" name={`ask-${a.id}`} value={o} checked={picked === o} onChange={() => edit({ picked: o, typed: "" })} />
                <span className="inline-flex size-4 flex-none items-center justify-center rounded-full border-2 border-fg-dim text-on-accent peer-checked:border-accent peer-checked:bg-accent" aria-hidden>{picked === o ? <Check size={16} /> : null}</span>
                {o}
              </label>
            ))}
          </div>
        )}
        <label className="flex flex-col gap-1.5 text-small text-fg-muted">
          <span>{options.length > 0 ? t("question.other") : t("question.answer")}</span>
          <input
            className="h-(--control-h-sm) rounded-item border border-border-strong bg-field px-2.5 text-body-sm text-fg outline-none placeholder:text-fg-dim focus-visible:border-accent-line"
            data-ask-id={a.id}
            value={typed}
            placeholder={t("question.placeholder")}
            aria-label={t("question.answer")}
            onChange={(e) => edit({ picked: e.target.value ? null : picked, typed: e.target.value })}
            onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && (e.preventDefault(), send())}
          />
        </label>
      </div>
      <div className="flex items-center gap-1.5 border-t border-border px-3 py-2">
        {onOpenChat && <Button variant="ghost" size="sm" onPress={() => onOpenChat(a.chatId)}>{t("inbox.openChat")}</Button>}
        <span className="flex-1" />
        <Button variant="ghost" size="sm" onPress={() => onDecide(a.id, "denied")}>{t("question.skip")}</Button>
        <Button variant="primary" size="sm" isDisabled={text === ""} onPress={send}>{t("question.send")}</Button>
      </div>
    </section>
  )
}

/** A routine's "Ask me" step: approve the text the next steps get, or edit it first. */
function AskCard({ a, onDecide, onOpenChat, face, list }: { a: Approval; onDecide: Decide; onOpenChat?: (chatId: string) => void; face: boolean; list: boolean }) {
  const ctx = useCardContext(a)
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState("")
  const args = a.args.slice(0, 2000)
  const size = list ? "xs" : "sm"
  return (
    <Shell face={face ? ctx.face : undefined} title={ctx.name} meta={onOpenChat ? ctx.context : undefined} list={list}>
      {editing ? <Field label={t("flows.ask.edit")} multiline value={text} onChange={setText} autoFocus /> : <pre className={ARGS}>{args}</pre>}
      {editing ? (
        <ApCard.Actions>
          <span className="flex-1" />
          <Button variant="ghost" size={size} onPress={() => setEditing(false)}>{t("common.cancel")}</Button>
          <Button variant="primary" size={size} isDisabled={text.trim() === ""} onPress={() => (setEditing(false), onDecide(a.id, "approved", text.trim()))}>
            {t("flows.ask.approveEdited")}
          </Button>
        </ApCard.Actions>
      ) : (
        <Decisions
          a={a}
          onDecide={onDecide}
          focus
          size={size}
          lead={
            <>
              {onOpenChat && <Button variant="ghost" size={size} onPress={() => onOpenChat(a.chatId)}>{t("inbox.openChat")}</Button>}
              <Button variant="ghost" size={size} onPress={() => (setText(args), setEditing(true))}>{t("flows.ask.edit")}</Button>
            </>
          }
        />
      )}
    </Shell>
  )
}

/** A service to connect: an inbox row like the others (who, where), the service's tile and name, Ignore / Connect. */
function ConnectApproval({ a, onDecide, onOpenChat, list }: { a: Approval; onDecide: ApprovalCardProps["onDecide"]; onOpenChat?: (chatId: string) => void; list: boolean }) {
  const ctx = useCardContext(a)
  const navigate = useNavigate()
  const size = list ? "xs" : "sm"
  return (
    <Shell face={ctx.face} title={t("chat.connect.asks", { agent: ctx.name, name: a.summary })} meta={onOpenChat ? ctx.context : undefined} list={list}>
      <ApCard.Actions>
        {onOpenChat && <Button variant="ghost" size={size} onPress={() => onOpenChat(a.chatId)}>{t("inbox.openChat")}</Button>}
        <span className="flex-1" />
        <Button variant="secondary" size={size} onPress={() => onDecide(a.id, "denied")}>{t("chat.connect.ignore")}</Button>
        <Button variant="primary" size={size} onPress={() => (onDecide(a.id, "approved"), navigate("/settings/connectors"))}>{t("chat.connect.connect")}</Button>
      </ApCard.Actions>
    </Shell>
  )
}

/** A login to save for a site an agent needs: the same row as a service to connect, with the dialog that saves it. */
function LoginApproval({ a, onDecide, onOpenChat, list }: { a: Approval; onDecide: ApprovalCardProps["onDecide"]; onOpenChat?: (chatId: string) => void; list: boolean }) {
  const ctx = useCardContext(a)
  const size = list ? "xs" : "sm"
  return (
    <Shell face={ctx.face} title={t("chat.connect.asks", { agent: ctx.name, name: siteName(a) })} meta={onOpenChat ? ctx.context : undefined} list={list}>
      <ApCard.Actions>
        {onOpenChat && <Button variant="ghost" size={size} onPress={() => onOpenChat(a.chatId)}>{t("inbox.openChat")}</Button>}
        <span className="flex-1" />
        <LoginRequestActions approval={a} size={size} onDecide={(outcome) => onDecide(a.id, outcome)} />
      </ApCard.Actions>
    </Shell>
  )
}

export function ApprovalCard({ approval: a, onDecide, onOpenChat, focus = true, face = true, draft, onDraft, list = false }: ApprovalCardProps) {
  const ctx = useCardContext(a)
  if (isAskMe(a)) return <AskCard a={a} onDecide={onDecide} onOpenChat={onOpenChat} face={face} list={list} />
  if (isQuestion(a)) return <QuestionCard a={a} onDecide={onDecide} onOpenChat={onOpenChat} draft={draft} {...(onDraft ? { onDraft } : {})} />
  if (isConnect(a)) return <ConnectApproval a={a} onDecide={onDecide} onOpenChat={onOpenChat} list={list} />
  if (isLoginRequest(a)) return <LoginApproval a={a} onDecide={onDecide} onOpenChat={onOpenChat} list={list} />
  // With "Open the chat" the card says where it came from: the action first, who and where under it.
  const action = onOpenChat && !a.proposal && a.title ? capitalized(actionOf(a.title)) : undefined
  const head = action ?? ctx.name
  const meta = onOpenChat ? (action ? `${ctx.name} · ${ctx.context}` : ctx.context) : undefined
  const folder = a.consequence ? capitalized(actionOf(a.consequence)) : a.cwd ? t("approval.folder", { path: a.cwd }) : undefined
  return (
    <Shell face={face ? ctx.face : undefined} title={head} meta={meta} list={list}>
      <Details a={a} name={ctx.name} />
      {folder && <ApCard.Meta>{folder}</ApCard.Meta>}
      <Decisions a={a} onDecide={onDecide} focus={focus} size={list ? "xs" : "sm"} lead={onOpenChat && <Button variant="ghost" size={list ? "xs" : "sm"} onPress={() => onOpenChat(a.chatId)}>{t("inbox.openChat")}</Button>} />
    </Shell>
  )
}
