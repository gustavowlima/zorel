// A request that waits for the person, whatever asked: a yes or no, a question, a routine's "Ask me" step, a service to connect, a login
// to save, a page. One card for all (request-frame.tsx): the kind only fills its slots. The chat, the dialog over it and
// Notifications draw this one; `onDecide` sends the decision (the caller owns the engine call).
import { LoginRequestActions, siteName } from "../../components/vault/login-request"
import { formatAge, t } from "@zorel/i18n"
import { AgentFace, Button, Field, IconButton, Menu, cx } from "@zorel/ui"
import { ArrowUpRight, ChevronDown } from "@zorel/icons"
import { type ReactNode, useId, useState } from "react"
import { useNavigate } from "react-router"
import { agentName, chatTitle } from "../../shell/labels"
import { actionOf, approvalTitle, contextLine, isAskMe, isConnect, isLoginRequest, isQuestion, optionsOf, receiptTitle, requestBody, serviceName } from "../../shell/rules"
import { paths } from "../../shell/navigation"
import { useShell } from "../../shell/store"
import type { Agent, Approval } from "../../shell/types"
import { m } from "./messages"
import { RequestContent, RequestFrame, requestIcon, type RequestLook } from "./request-frame"

type Decide = (id: string, outcome: "approved" | "always" | "denied", reason?: string) => void

/** What the person has picked or typed for a question and not yet sent. */
export interface QuestionDraft {
  picked: string | null
  typed: string
}
const NO_DRAFT: QuestionDraft = { picked: null, typed: "" }

interface ApprovalCardProps {
  approval: Approval
  agents: readonly Agent[]
  onDecide: Decide
  look?: RequestLook
  /** It stands outside its agent's reply: it says whose it is, and `where`. */
  who?: boolean
  where?: string | undefined
  /** Adds the button that opens the chat it came from. */
  onOpenChat?: ((chatId: string) => void) | undefined
  /** The card in focus carries the solid Approve (only one per place). */
  focus?: boolean
  /** A question's draft kept by the caller, keyed by the approval: a list that unmounts the card (a long chat) does not lose it. Without it the card keeps its own. */
  draft?: QuestionDraft | undefined
  onDraft?: ((draft: QuestionDraft) => void) | undefined
}

/** What it asks, without the agent's name. */
export function requestTitle(a: Approval): string {
  if (isQuestion(a)) return a.summary
  if (isAskMe(a)) return a.summary
  if (isConnect(a)) return m("needs", { name: serviceName(a.summary) })
  if (isLoginRequest(a)) return t("vault.askTitle", { host: siteName(a) })
  if (a.proposal) return receiptTitle(a)
  return a.title ? m("wants", { action: actionOf(a.title) }) : a.summary || a.tool
}

function Under({ a, agents, who, where }: Pick<ApprovalCardProps, "agents" | "who" | "where"> & { a: Approval }) {
  const index = agents.findIndex((g) => g.id === a.agentId)
  const name = agentName(agents, a.agentId)
  const lacks = isConnect(a) ? t("chat.connect.notConnected") : isLoginRequest(a) ? t("vault.askSafe") : undefined
  return (
    <>
      {lacks && <p className="m-0 text-small leading-small text-fg-muted">{lacks}</p>}
      {who && (
        <p className="m-0 flex min-w-0 items-center gap-1.5 text-small leading-small text-fg-muted">
          <AgentFace name={name} color={agents[index]?.color} position={Math.max(index, 0)} size={16} />
          <span className="min-w-0 truncate">{contextLine(name, where)}</span>
        </p>
      )}
    </>
  )
}

export function ApprovalCard(props: ApprovalCardProps) {
  const { approval: a, agents, onDecide, look = "card", who = false, where, onOpenChat, focus = true, draft, onDraft } = props
  const navigate = useNavigate()
  const answer = useAnswer(a, onDecide, draft, onDraft)
  // Words being written: the text an "Ask me" step approves, or what should change in what was asked.
  const [writing, setWriting] = useState<{ what: "text" | "change"; words: string }>()
  const name = agentName(agents, a.agentId)
  const yes = focus ? "primary" : "secondary"
  const body = isQuestion(a) ? undefined : requestBody(a)
  const words = writing?.words.trim() ?? ""

  const actions = ((): ReactNode => {
    if (writing) {
      const edits = writing.what === "text"
      return (
        <>
          <Button size="sm" onPress={() => setWriting(undefined)}>{t("common.cancel")}</Button>
          <Button variant={yes} size="sm" isDisabled={words === ""} onPress={() => (setWriting(undefined), onDecide(a.id, edits ? "approved" : "denied", words))}>{t(edits ? "flows.ask.approveEdited" : "question.send")}</Button>
        </>
      )
    }
    if (isQuestion(a)) {
      return (
        <>
          <Button size="sm" onPress={answer.skip}>{t("question.skip")}</Button>
          <Button variant={yes} size="sm" isDisabled={answer.text === ""} onPress={answer.send}>{t("question.send")}</Button>
        </>
      )
    }
    if (isLoginRequest(a)) return <LoginRequestActions approval={a} focus={focus} onDecide={(outcome) => onDecide(a.id, outcome)} />
    if (isConnect(a)) {
      return (
        <>
          <Button size="sm" onPress={() => onDecide(a.id, "denied")}>{t("chat.connect.ignore")}</Button>
          <Button variant={yes} size="sm" onPress={() => (onDecide(a.id, "approved"), navigate(paths.connect(a.summary)))}>{t("chat.connect.connect")}</Button>
        </>
      )
    }
    // Only a turn can hear what should change: a routine's step has none.
    const left = isAskMe(a) ? { what: "text" as const, label: t("flows.ask.edit"), words: a.args } : a.turnId ? { what: "change" as const, label: m("askChange"), words: "" } : undefined
    return (
      <>
        {left && <Button variant="ghost" size="sm" className="mr-auto" onPress={() => setWriting(left)}>{left.label}</Button>}
        {/* No and yes stay on one line; in a narrow card the change stands above them. */}
        <span className="ml-auto flex gap-2">
          <Button size="sm" onPress={() => onDecide(a.id, "denied")}>{t("approval.deny")}</Button>
          <span className="flex gap-px">
            <Button variant={yes} size="sm" className={a.alwaysKey === null ? undefined : "rounded-r-none"} onPress={() => onDecide(a.id, "approved")}>{a.actionLabel ? actionOf(a.actionLabel) : t("approval.allow")}</Button>
            {a.alwaysKey !== null && (
              <Menu
                trigger={<IconButton icon={ChevronDown} label={t("common.more")} variant={yes} className="rounded-l-none" />}
                items={[{ id: "always", label: t("approval.allowAlways"), hint: t("approval.allowAlwaysHint") }]}
                onAction={() => onDecide(a.id, "always")}
              />
            )}
          </span>
        </span>
      </>
    )
  })()

  return (
    <RequestFrame
      look={look}
      label={t(isQuestion(a) ? "question.label" : "chat.tray.asks", { agent: name })}
      icon={requestIcon(a)}
      title={requestTitle(a)}
      {...(isQuestion(a) && { titleClass: "ap-ask-question" })}
      under={<Under a={a} agents={agents} who={who} where={where} />}
      end={onOpenChat && <IconButton icon={ArrowUpRight} label={t("inbox.openChat")} onPress={() => onOpenChat(a.chatId)} />}
      notes={[
        a.consequence && m("ifYes", { what: actionOf(a.consequence) }),
        a.cwd ? t("approval.folder", { path: a.cwd }) : undefined,
        a.review ? t(`approval.review.${a.review.verdict ?? "none"}`, { agent: agentName(agents, a.review.by) }) : undefined
      ]}
      actions={actions}
    >
      {isQuestion(a) ? <QuestionBody answer={answer} /> : writing?.what !== "text" && body ? <RequestContent body={body} /> : null}
      {writing && <Field label={writing.what === "text" ? t("flows.ask.edit") : m("whatChange")} multiline value={writing.words} onChange={(next) => setWriting({ ...writing, words: next })} autoFocus />}
    </RequestFrame>
  )
}

/** The card in Notifications: whose it is, the chat it came from and how long it waits. */
export function WaitingCard({ approval: a, ...props }: Pick<ApprovalCardProps, "approval" | "onDecide" | "onOpenChat" | "focus">) {
  const { agents, chats, projects } = useShell()
  const chat = chats.find((c) => c.id === a.chatId)
  const project = projects.find((p) => p.id === chat?.projectId)
  return <ApprovalCard {...props} approval={a} agents={agents} look="list" who where={contextLine(chat && t("inbox.card.inChat", { title: chatTitle(chat) }), project?.name, formatAge(a.createdAt))} />
}

/** The answer to a question being written: a typed one wins over a picked option; an empty one sends nothing. */
function useAnswer(a: Approval, onDecide: Decide, draft?: QuestionDraft, onDraft?: (draft: QuestionDraft) => void) {
  const [own, setOwn] = useState(NO_DRAFT)
  const { picked, typed } = draft ?? own
  const text = typed.trim() || picked || ""
  return { a, picked, typed, text, edit: onDraft ?? setOwn, send: () => text && onDecide(a.id, "approved", text), skip: () => onDecide(a.id, "denied") }
}
type Answer = ReturnType<typeof useAnswer>

const CHOICE = "relative flex min-h-10 cursor-default items-center gap-2.5 px-3 py-0.5 text-left text-body-sm text-fg hover:bg-hover"
/** A choice's mark: a quiet ring, filled around a dot once it is the answer. */
const ChoiceMark = ({ on }: { on: boolean }) => <span className={cx("size-4 flex-none rounded-full", on ? "border-5 border-accent bg-on-accent" : "border-[1.5px] border-fg-dim")} aria-hidden />

/** A question's options and the field for an answer of one's own. */
function QuestionBody({ answer: { a, picked, typed, edit, send } }: { answer: Answer }) {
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
