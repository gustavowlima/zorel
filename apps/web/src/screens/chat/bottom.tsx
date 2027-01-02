// What waits above the box (chat.rs `bottom`): the notice that every route hit its limit and the chat goes on by itself, the
// teammates an agent waits on (with their task), the requests whose card is out of sight, (the queue, Send now, Stop and the box are the composer's).
import { formatTime, t } from "@zorel/i18n"
import { Button, cx } from "@zorel/ui"
import { Branch, ChevronRight, Clock } from "@zorel/icons"
import { useMemo } from "react"
import { useShell } from "../../shell/store"
import { stateOf } from "../tasks/rules"
import type { Task } from "../tasks/types"
import { useChatCtx } from "./chat-context"
import { m } from "./messages"
import { waitLabel } from "./model/labels"
import { teamAtWork } from "./model/team"
import { askedIn, foldedOf } from "./model/works"
import { AnswerButton } from "./rows/answer-dialog"
import { BARE } from "./rows/parts"
import { Elapsed } from "./rows/work-card"
import { m as map } from "./team-map/messages"
import { TONE } from "./ui"

const NOTICE = "flex items-center gap-3 rounded-card border border-border px-3 py-2 text-fg-secondary"
const NOTICE_TEXT = "m-0 min-w-0 flex-1"

/** Every route hit its usage limit: the chat goes on by itself at the reset, until you cancel or write. */
export function ResumeNotice({ at, onCancel }: { at: number; onCancel: () => void }) {
  return (
    <div className={NOTICE}>
      <Clock size={16} className={TONE.warning} aria-hidden />
      <p className={NOTICE_TEXT}>{t("chat.resumesAt", { time: formatTime(at) })}</p>
      <Button variant="ghost" size="sm" onPress={onCancel}>{t("common.cancel")}</Button>
    </div>
  )
}

/** The teammates an agent here waits on: a line each, and the task it gave, opened beside the chat. Not a task that waits for the person, whose request is in the conversation, nor one on a request's card. */
export function Waits() {
  const ctx = useChatCtx()
  const { approvals } = useShell()
  const folded = foldedOf(ctx.works)
  const waits = (ctx.chat.status?.waits ?? []).filter((wait) => !folded.has(wait.taskChatId ?? "") && !approvals.some((a) => a.chatId === wait.taskChatId))
  return (
    <>
      {waits.map((wait) => (
        <div key={wait.agentId} className={NOTICE}>
          <Clock size={16} className={TONE.muted} aria-hidden />
          <p className={NOTICE_TEXT}>{waitLabel(wait, ctx.agents)}</p>
          {wait.taskChatId ? <Button variant="ghost" size="sm" onPress={() => ctx.actions.openTask(wait.taskChatId!)}>{t("status.openTask")}</Button> : null}
        </div>
      ))}
    </>
  )
}

/** While more than one agent is on a request: the way to the map of who does what (spec 066). `tasks`: those of this chat's requests. */
export function TeamButton({ tasks }: { tasks: readonly Task[] }) {
  const { chat, actions } = useChatCtx()
  const { approvals, statuses } = useShell()
  const turn = useMemo(() => {
    const now = Object.fromEntries(statuses)
    const moving = tasks.filter((x) => x.taskChatId && ["needs", "working", "waiting"].includes(stateOf(x, approvals, now)))
    return teamAtWork({ messages: chat.messages, lives: chat.lives, requests: new Set(moving.flatMap((x) => x.requestId ?? [])) })
  }, [tasks, chat.messages, chat.lives, approvals, statuses])
  if (!turn) return null
  return (
    <Button variant="ghost" size="sm" className="self-start px-2 text-small text-fg-muted" onPress={() => actions.openTrace(turn)}>
      <Branch size={16} aria-hidden />
      {map("seeTeam")}
    </Button>
  )
}

const LINE = "flex min-h-(--control-h-xs) items-center gap-3 px-3 text-small text-fg-muted"
const LINE_BUTTON = cx(BARE, "flex min-w-0 flex-1 items-center gap-1 hover:text-fg-secondary")
const GO = <ChevronRight size={16} className="ml-auto flex-none text-fg-dim" aria-hidden />

/** What goes on out of sight, in one line. `inHeader`: the request the header already shows, said here only when it waits for an answer. A request first: how far along, what waits for the person, and the way to its card. Else the last command left running, and the way to what it prints. */
export function WorkLine({ hidden, inHeader, onShow }: { hidden: ReadonlySet<string>; inHeader: string | undefined; onShow: (id: string) => void }) {
  const { works, waits, actions } = useChatCtx()
  const away = works.filter((w) => !w.ended && hidden.has(w.id) && (w.id !== inHeader || w.parts.some((p) => p.approval)))
  const asked = askedIn(away)[0]
  const to = away.find((w) => w.parts.some((p) => p.approval && p.approval === asked?.approval)) ?? away.at(-1)
  if (!to) {
    const running = waits.filter((w) => w.state === "running" && w.until == null && hidden.has(w.id)) // a time runs nothing
    const last = running.at(-1)
    return last ? (
      <div className={LINE}>
        <button type="button" className={LINE_BUTTON} onClick={() => actions.openWait(last.id)}>
          <span className="min-w-0 truncate">{last.why}</span>
          <span className="flex-none tabular-nums">· <Elapsed since={last.startedAt} />{running.length > 1 ? ` · ${m("waitsMore", { count: running.length - 1 })}` : ""}</span>
          {GO}
        </button>
      </div>
    ) : null
  }
  return (
    <div className={LINE}>
      <button type="button" className={LINE_BUTTON} onClick={() => onShow(to.id)}>
        <span className="min-w-0 truncate">{away.length > 1 ? m("worksMoving", { count: away.length }) : to.title}</span>
        {away.length > 1 ? null : <span className="flex-none tabular-nums">· {to.percent}%</span>}
        {asked ? null : GO}
      </button>
      {asked ? <AnswerButton approval={asked.approval} about={asked.about} onPress={() => actions.answer(asked.approval.id)} /> : null}
    </div>
  )
}
