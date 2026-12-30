// An approval, a question or a routine's "Ask me" step as a card (GPUI screens/approval.rs). Shared by the inbox and the
// chat: `onDecide` sends the decision (the caller owns the engine call), `onOpenChat` adds "Open the chat" when given.
import { LoginRequestActions, siteName } from "../../components/vault/login-request"
import { formatAge, t } from "@zorel/i18n"
import { AgentFace, Button, Field, Collapse, cx } from "@zorel/ui"
import { ChevronDown, ChevronUp } from "@zorel/icons"
import { type ReactNode, useId, useState } from "react"
import { agentName, chatTitle } from "../../shell/labels"
import { actionOf, approvalTitle, capitalized, contextLine, isAskMe, isConnect, isLoginRequest, isQuestion, optionsOf, requestText, serviceName } from "../../shell/rules"
import { paths } from "../../shell/navigation"
import { useShell } from "../../shell/store"
import { useNavigate } from "react-router"
import { ApCard } from "./approval-parts"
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
  /** A question's draft kept by the caller, keyed by the approval: a list that unmounts the card (a long chat) does not lose it. Without it the card keeps its own. */
  draft?: QuestionDraft | undefined
  onDraft?: (draft: QuestionDraft) => void
  /** The card sits in a list (Notifications): flat, with small buttons. */
  list?: boolean
}

/** The block of text a card shows: a command or the arguments of a tool. */
const CODE = "rounded-block bg-code px-3.5 py-2.5 font-mono text-small break-words"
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
        <Button size={size} aria-description={t("approval.allowAlwaysHint")} onPress={() => onDecide(a.id, "always")}>
          {t("approval.allowAlways")}
        </Button>
      )}
      <Button variant="secondary" size={size} onPress={() => onDecide(a.id, "denied")}>{t("approval.deny")}</Button>
      <Button variant={focus ? "primary" : "secondary"} size={size} onPress={() => onDecide(a.id, "approved")}>{t("approval.allow")}</Button>
    </ApCard.Actions>
  )
}

/** Exactly what a yes lets happen, whole: a long one scrolls, nothing is left out without saying so. */
export function RequestText({ approval }: { approval: Approval }) {
  const text = requestText(approval)
  // biome-ignore lint/a11y/noNoninteractiveTabindex: a long command scrolls, and the keyboard must reach its end.
  return text ? <pre className={ARGS} tabIndex={0}>{text}</pre> : null
}

/** What the agent wants to run: a command on one slim line, else the title and tool with the arguments to open. */
function Details({ a, name }: { a: Approval; name: string }) {
  const [open, setOpen] = useState(false)
  if (a.kind === "command") return <RequestText approval={a} />
  return (
    <div className="flex flex-col items-start gap-1">
      <strong className="font-medium">{approvalTitle(a, name)}</strong>
      <ApCard.Meta>{a.tool}</ApCard.Meta>
      <Button variant="ghost" size="sm" aria-expanded={open} onPress={() => setOpen((o) => !o)}>
        {t("flows.form.args")}
        {open ? <ChevronUp size={16} aria-hidden /> : <ChevronDown size={16} aria-hidden />}
      </Button>
      <Collapse open={open}><RequestText approval={a} /></Collapse>
    </div>
  )
}

/** The answer to a question being written: a typed one wins over a picked option; an empty one sends nothing. */
export function useAnswer(a: Approval, onDecide: Decide, draft?: QuestionDraft, onDraft?: (draft: QuestionDraft) => void) {
  const [own, setOwn] = useState(NO_DRAFT)
  const { picked, typed } = draft ?? own
  const text = typed.trim() || picked || ""
  return { a, picked, typed, text, edit: onDraft ?? setOwn, send: () => text && onDecide(a.id, "approved", text), skip: () => onDecide(a.id, "denied") }
}
type Answer = ReturnType<typeof useAnswer>

const CHOICE = "relative flex min-h-10 cursor-default items-center gap-2.5 px-3 py-0.5 text-left text-body-sm text-fg hover:bg-hover"
/** A choice's mark: a quiet ring, filled around a dot once it is the answer. */
const ChoiceMark = ({ on }: { on: boolean }) => <span className={cx("size-4 flex-none rounded-full", on ? "border-5 border-accent bg-on-accent" : "border-[1.5px] border-fg-dim")} aria-hidden />

/** The question, its options and the field for an answer of one's own. */
export function QuestionBody({ answer: { a, picked, typed, edit, send } }: { answer: Answer }) {
  const options = optionsOf(a)
  const id = useId() // the same question may be on screen twice: in a task's chat and in the dialog over it
  const field = (
    <input
      id={id}
      className={options.length > 0 ? "h-(--control-h) min-w-0 flex-1 border-0 bg-transparent p-0 text-body-sm text-fg outline-none placeholder:text-fg-dim" : "h-(--control-h) rounded-item border border-border-strong bg-field px-3 text-body-sm text-fg outline-none placeholder:text-fg-dim focus-visible:border-border-field-focus"}
      data-ask-id={a.id}
      value={typed}
      placeholder={t(options.length > 0 ? "question.other" : "question.placeholder")}
      aria-label={t("question.answer")}
      onChange={(e) => edit({ picked: e.target.value ? null : picked, typed: e.target.value })}
      onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && (e.preventDefault(), send())}
    />
  )
  return (
    <>
      {/* ap-ask-question: kept as the hook the chat test finds the question by. */}
      <p className="ap-ask-question m-0 text-lead leading-lead font-semibold text-fg">{a.summary}</p>
      {options.length > 0 ? (
        // One list: what it offers, then an answer of one's own as its last line.
        <div className="flex flex-col divide-y divide-border overflow-hidden rounded-item border border-border">
          {/* Real radios, one group per question: one Tab stop, the arrows move the choice. The input is invisible; its mark is drawn beside it. */}
          <div className="flex flex-col divide-y divide-border" role="radiogroup" aria-label={a.summary}>
            {options.map((o) => (
              <label key={o} className={CHOICE}>
                <input type="radio" className="peer absolute inset-0 m-0 size-full cursor-[inherit] opacity-0" name={`ask-${id}`} value={o} checked={picked === o} onChange={() => edit({ picked: o, typed: "" })} />
                <ChoiceMark on={picked === o} />
                {o}
              </label>
            ))}
          </div>
          <label htmlFor={id} className={cx(CHOICE, "cursor-text")}>
            <ChoiceMark on={typed.trim() !== ""} />
            {field}
          </label>
        </div>
      ) : (
        <label htmlFor={id} className="flex flex-col gap-1.5 text-small text-fg-muted">
          <span>{t("question.answer")}</span>
          {field}
        </label>
      )}
    </>
  )
}

export function QuestionActions({ answer: { text, send, skip }, size, focus = true }: { answer: Answer; size: "xs" | "sm"; focus?: boolean }) {
  return (
    <>
      <Button size={size} onPress={skip}>{t("question.skip")}</Button>
      <Button variant={focus ? "primary" : "secondary"} size={size} isDisabled={text === ""} onPress={send}>{t("question.send")}</Button>
    </>
  )
}

function QuestionCard({ a, onDecide, onOpenChat, draft, onDraft, list, focus }: { focus: boolean; a: Approval; onDecide: Decide; onOpenChat?: (chatId: string) => void; draft?: QuestionDraft | undefined; onDraft?: (draft: QuestionDraft) => void; list: boolean }) {
  const ctx = useCardContext(a)
  const answer = useAnswer(a, onDecide, draft, onDraft)
  const size = list ? "xs" : "sm"
  return (
    <ApCard look={list ? "list" : "card"} role="region" aria-label={t("question.label", { agent: ctx.name })}>
      <ApCard.Head>
        {ctx.face}
        <ApCard.Who>
          <ApCard.Title>{ctx.name}</ApCard.Title>
          {onOpenChat && <ApCard.Meta>{ctx.context}</ApCard.Meta>}
        </ApCard.Who>
      </ApCard.Head>
      <QuestionBody answer={answer} />
      <ApCard.Actions>
        {onOpenChat && <Button variant="ghost" size={size} onPress={() => onOpenChat(a.chatId)}>{t("inbox.openChat")}</Button>}
        <span className="flex-1" />
        <QuestionActions answer={answer} size={size} focus={focus} />
      </ApCard.Actions>
    </ApCard>
  )
}

/** A routine's "Ask me" step: approve the text the next steps get, or edit it first. */
function AskCard({ a, onDecide, onOpenChat, list, focus }: { focus: boolean; a: Approval; onDecide: Decide; onOpenChat?: (chatId: string) => void; list: boolean }) {
  const ctx = useCardContext(a)
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState("")
  const args = a.args.slice(0, 2000)
  const size = list ? "xs" : "sm"
  return (
    <Shell face={ctx.face} title={ctx.name} meta={onOpenChat ? ctx.context : undefined} list={list}>
      {editing ? <Field label={t("flows.ask.edit")} multiline value={text} onChange={setText} autoFocus /> : <pre className={ARGS}>{args}</pre>}
      {editing ? (
        <ApCard.Actions>
          <span className="flex-1" />
          <Button size={size} onPress={() => setEditing(false)}>{t("common.cancel")}</Button>
          <Button variant={focus ? "primary" : "secondary"} size={size} isDisabled={text.trim() === ""} onPress={() => (setEditing(false), onDecide(a.id, "approved", text.trim()))}>
            {t("flows.ask.approveEdited")}
          </Button>
        </ApCard.Actions>
      ) : (
        <Decisions
          a={a}
          onDecide={onDecide}
          focus={focus}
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

/** Something an agent lacks (`name`: a service to connect, a site's login to save): an inbox row like the others, its two answers as children. */
function NeedCard({ a, name, onOpenChat, list, children }: { a: Approval; name: string; onOpenChat?: (chatId: string) => void; list: boolean; children: ReactNode }) {
  const ctx = useCardContext(a)
  return (
    <Shell face={ctx.face} title={t("chat.connect.asks", { agent: ctx.name, name })} meta={onOpenChat ? ctx.context : undefined} list={list}>
      <ApCard.Actions>
        {onOpenChat && <Button variant="ghost" size={list ? "xs" : "sm"} onPress={() => onOpenChat(a.chatId)}>{t("inbox.openChat")}</Button>}
        <span className="flex-1" />
        {children}
      </ApCard.Actions>
    </Shell>
  )
}

function ConnectActions({ service, size, focus, onDecide }: { focus: boolean; service: string; size: "xs" | "sm"; onDecide: (outcome: "approved" | "denied") => void }) {
  const navigate = useNavigate()
  return (
    <>
      <Button variant="secondary" size={size} onPress={() => onDecide("denied")}>{t("chat.connect.ignore")}</Button>
      <Button variant={focus ? "primary" : "secondary"} size={size} onPress={() => (onDecide("approved"), navigate(paths.connect(service)))}>{t("chat.connect.connect")}</Button>
    </>
  )
}

export function ApprovalCard({ approval: a, onDecide, onOpenChat, focus = true, draft, onDraft, list = false }: ApprovalCardProps) {
  const ctx = useCardContext(a)
  if (isAskMe(a)) return <AskCard focus={focus} a={a} onDecide={onDecide} onOpenChat={onOpenChat} list={list} />
  if (isQuestion(a)) return <QuestionCard focus={focus} a={a} onDecide={onDecide} onOpenChat={onOpenChat} draft={draft} {...(onDraft ? { onDraft } : {})} list={list} />
  const size = list ? "xs" : "sm"
  if (isConnect(a)) return <NeedCard a={a} name={serviceName(a.summary)} onOpenChat={onOpenChat} list={list}><ConnectActions focus={focus} service={a.summary} size={size} onDecide={(outcome) => onDecide(a.id, outcome)} /></NeedCard>
  if (isLoginRequest(a)) return <NeedCard a={a} name={siteName(a)} onOpenChat={onOpenChat} list={list}><LoginRequestActions approval={a} size={size} onDecide={(outcome) => onDecide(a.id, outcome)} /></NeedCard>
  // With "Open the chat" the card says where it came from: the action first, who and where under it.
  const action = onOpenChat && !a.proposal && a.title ? capitalized(actionOf(a.title)) : undefined
  const head = action ?? ctx.name
  const meta = onOpenChat ? (action ? `${ctx.name} · ${ctx.context}` : ctx.context) : undefined
  const folder = a.consequence ? capitalized(actionOf(a.consequence)) : a.cwd ? t("approval.folder", { path: a.cwd }) : undefined
  return (
    <Shell face={ctx.face} title={head} meta={meta} list={list}>
      <Details a={a} name={ctx.name} />
      {folder && <ApCard.Meta>{folder}</ApCard.Meta>}
      {a.review && <ApCard.Meta>{t(`approval.review.${a.review.verdict ?? "none"}`, { agent: agentName(ctx.agents, a.review.by) })}</ApCard.Meta>}
      <Decisions a={a} onDecide={onDecide} focus={focus} size={list ? "xs" : "sm"} lead={onOpenChat && <Button variant="ghost" size={list ? "xs" : "sm"} onPress={() => onOpenChat(a.chatId)}>{t("inbox.openChat")}</Button>} />
    </Shell>
  )
}
