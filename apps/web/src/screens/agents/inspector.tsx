// The agent picked on the list, beside it: who it is, Chat and Edit, what waits for you, where it works, its instructions
// and its latest runs. Its page (Edit) has everything else.
import { formatAge, t } from "@zorel/i18n"
import { AgentFace, Button, IconButton, buttonStyles, cx } from "@zorel/ui"
import { CommentIcon, PanelRight } from "@zorel/icons"
import { type ReactNode, useState } from "react"
import { Link, useNavigate } from "react-router"
import { engine } from "../../engine"
import { actionOf } from "../../shell/rules"
import { chatTitle } from "../../shell/labels"
import { useShell } from "../../shell/store"
import { useResource } from "../../state/resource"
import { AgentMenu, type AgentActions } from "./agent-row"
import { type ChatStatus, openTalk } from "./data"
import { m } from "./messages"
import type { Places } from "./rules"
import type { Agent, Chat } from "./types"
import { ErrorText, refusal } from "./ui"

const RUNS_SHOWN = 3
const NAMES_SHOWN = 2

const names = (all: readonly string[]) => (all.length === 0 ? m("none") : all.length <= NAMES_SHOWN ? all.join(", ") : m("andMore", { names: all.slice(0, NAMES_SHOWN).join(", "), n: all.length - NAMES_SHOWN }))

function Part({ title, bar, children }: { title: ReactNode; bar?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex min-h-(--control-h-sm) items-center justify-between gap-3">
        <h3 className="m-0 text-lead leading-lead font-semibold tracking-[-0.01em]">{title}</h3>
        {bar}
      </div>
      {children}
    </section>
  )
}

function Pair({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-4">
      <span className="flex-none text-fg-muted">{label}</span>
      <span className="min-w-0 text-right [overflow-wrap:anywhere]">{children}</span>
    </div>
  )
}

const MORE = cx(buttonStyles({ variant: "ghost", size: "sm" }), "-mr-2.5")

export function Inspector({ agent, position, status, chats, places, where, onClose, floating, ...actions }: AgentActions & {
  agent: Agent
  position: number
  status: ChatStatus | undefined
  chats: readonly Chat[]
  places: Places
  /** The "Where it works" menu. */
  where: ReactNode
  onClose: () => void
  /** Over the list, on a window with no room beside it. */
  floating: boolean
}) {
  const navigate = useNavigate()
  const { approvals } = useShell()
  const runs = useResource(() => engine.agents.runs(agent.id), ["chats"], `agents.runs:${agent.id}`)
  const [error, setError] = useState<string | null>(null)
  const now = Date.now()
  const waiting = status?.state === "waiting"
  const asked = approvals.find((a) => a.agentId === agent.id)
  const askedChat = chats.find((c) => c.id === (asked?.chatId ?? status?.chatId))
  const list = runs.state.kind === "ready" ? runs.state.data.slice(0, RUNS_SHOWN) : []
  const page = `/agents/${agent.id}`
  const talk = () => openTalk(chats, agent).then((id) => navigate(`/chat/${id}`), (e: unknown) => setError(refusal(e, t("agent.saveFailed"))))

  return (
    <aside
      aria-label={agent.name}
      className={cx("flex w-105 flex-none flex-col gap-10 overflow-y-auto rounded-card bg-surface p-7", floating ? "fixed top-4 right-4 bottom-4 z-30 max-w-[calc(100vw-32px)] border border-border shadow-popover" : "sticky top-2 m-2 h-[calc(var(--app-h,100dvh)-34px)]")}
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-4">
          <AgentFace name={agent.name} color={agent.color} position={position} size={56} working={status?.state === "running"} />
          <div className="flex min-w-0 flex-1 flex-col">
            <h2 className="m-0 truncate text-metric leading-metric font-semibold tracking-[-0.02em]">{agent.name}</h2>
            <span className="truncate text-fg-muted">{agent.title || m("noRole")}</span>
          </div>
          <IconButton icon={PanelRight} label={m("closePanel")} onPress={onClose} />
        </div>
        {agent.description && <p className="m-0 text-fg-muted [overflow-wrap:anywhere]">{agent.description}</p>}
        <div className="flex gap-2">
          <Button className="flex-1" onPress={() => void talk()}><CommentIcon size={16} aria-hidden />{m("talk")}</Button>
          <Button className="flex-1" onPress={() => navigate(page)}>{m("edit")}</Button>
          <AgentMenu agent={agent} variant="secondary" {...actions} />
        </div>
        {error && <ErrorText role="alert">{error}</ErrorText>}
      </div>
      {(waiting || asked) && (
        <Part title={<span className="text-warning">{m("waits")}</span>} bar={askedChat && <span className="min-w-0 truncate text-small text-fg-muted">{chatTitle(askedChat)}</span>}>
          {asked && <p className="m-0 [overflow-wrap:anywhere]">{asked.title ? actionOf(asked.title) : asked.summary}</p>}
          <Button variant="primary" className="self-end" onPress={() => navigate(`/chat/${asked?.chatId ?? status?.chatId}`)}>{m("seeRequest")}</Button>
        </Part>
      )}
      <Part title={m("where")} bar={where}>
        <div className="flex flex-col gap-2">
          <Pair label={m("channels")}>{names(places.channels.map(chatTitle))}</Pair>
          <Pair label={m("projects")}>{names(places.projects.map((p) => p.name))}</Pair>
        </div>
      </Part>
      <Part title={m("instructions")} bar={<Link to={`${page}?tab=profile`} className={MORE}>{m("open")}</Link>}>
        {agent.instructions.trim() ? <p className="m-0 line-clamp-6 flex-none whitespace-pre-wrap [overflow-wrap:anywhere]">{agent.instructions}</p> : <p className="m-0 text-fg-muted">{m("noInstructions")}</p>}
      </Part>
      <Part title={m("runs")} bar={<Link to={`${page}?tab=activity`} className={MORE}>{m("seeAll")}</Link>}>
        {list.length === 0 ? <p className="m-0 text-fg-muted">{m("noRuns")}</p> : (
          <div className="flex flex-col">
            {list.map((run) => {
              const chat = chats.find((c) => c.id === run.chatId)
              const failed = run.state === "failed"
              const when = run.state === "running" ? t("agent.work.running") : formatAge(run.endedAt ?? run.startedAt ?? now, now)
              return (
                <Link key={run.turnId} to={`/chat/${run.chatId}${run.messageId ? `?at=${run.messageId}` : ""}`} className="-mx-2 flex min-h-9 items-center justify-between gap-4 rounded-control px-2 text-inherit no-underline transition-colors duration-(--dur-fast) hover:bg-hover active:bg-hover touch:min-h-11">
                  <span className="min-w-0 truncate">{chat ? chatTitle(chat) : t("agent.work.deletedChat")}</span>
                  <span className={cx("flex-none text-small", failed ? "text-danger" : "text-fg-muted")}>{failed ? `${m("failed")} · ${when}` : when}</span>
                </Link>
              )
            })}
          </div>
        )}
      </Part>
    </aside>
  )
}
