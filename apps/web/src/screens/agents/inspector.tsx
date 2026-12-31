// The agent picked on the list, beside it: who it is, Chat and Edit, what waits for you, where it works, its instructions
// and its latest runs. Its page (Edit) has everything else.
import { formatAge, t } from "@zorel/i18n"
import { AgentFace, Button, IconButton, SideGroup, SidePanel, buttonStyles, cx, sideRowStyles } from "@zorel/ui"
import { Close, CommentIcon } from "@zorel/icons"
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

function Pair({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-7 items-center justify-between gap-4">
      <span className="flex-none text-fg-muted">{label}</span>
      <span className="min-w-0 text-right [overflow-wrap:anywhere]">{children}</span>
    </div>
  )
}

const MORE = cx(buttonStyles({ variant: "ghost", size: "sm" }), "text-small font-normal text-fg-muted")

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
    <SidePanel
      aria-label={agent.name}
      className={cx("w-90 overflow-y-auto text-body-sm", floating && "absolute inset-y-0 right-0 z-30 shadow-float")}
    >
      <div className="flex flex-none flex-col gap-3 border-b border-border p-4">
        <div className="flex items-center gap-3">
          <AgentFace name={agent.name} color={agent.color} position={position} size={40} working={status?.state === "running"} />
          <div className="flex min-w-0 flex-1 flex-col">
            <h2 className="m-0 truncate text-lead leading-lead font-semibold tracking-[-0.01em]">{agent.name}</h2>
            <span className="truncate text-small text-fg-muted">{agent.title || m("noRole")}</span>
          </div>
          <IconButton icon={Close} label={m("closePanel")} onPress={onClose} />
        </div>
        {agent.description && <p className="m-0 text-fg-muted [overflow-wrap:anywhere]">{agent.description}</p>}
        <div className="flex gap-2">
          <Button size="sm" className="flex-1" onPress={() => void talk()}><CommentIcon size={16} aria-hidden />{m("talk")}</Button>
          <Button size="sm" className="flex-1" onPress={() => navigate(page)}>{m("edit")}</Button>
          <AgentMenu agent={agent} variant="secondary" {...actions} />
        </div>
        {error && <ErrorText role="alert">{error}</ErrorText>}
      </div>
      {(waiting || asked) && (
        <SideGroup title={<span className="text-warning">{m("waits")}</span>} action={askedChat && <span className="min-w-0 truncate text-small text-fg-muted">{chatTitle(askedChat)}</span>}>
          {asked && <p className="m-0 [overflow-wrap:anywhere]">{asked.title ? actionOf(asked.title) : asked.summary}</p>}
          <Button variant="primary" className="self-end" onPress={() => navigate(`/chat/${asked?.chatId ?? status?.chatId}`)}>{m("seeRequest")}</Button>
        </SideGroup>
      )}
      <SideGroup title={m("where")} action={where}>
        <div className="flex flex-col">
          <Pair label={m("channels")}>{names(places.channels.map(chatTitle))}</Pair>
          <Pair label={m("projects")}>{names(places.projects.map((p) => p.name))}</Pair>
        </div>
      </SideGroup>
      <SideGroup title={m("instructions")} action={<Link to={`${page}?tab=profile`} className={MORE}>{m("open")}</Link>}>
        {agent.instructions.trim() ? <p className="m-0 line-clamp-6 flex-none whitespace-pre-wrap [overflow-wrap:anywhere]">{agent.instructions}</p> : <p className="m-0 text-fg-muted">{m("noInstructions")}</p>}
      </SideGroup>
      <SideGroup title={m("runs")} action={<Link to={`${page}?tab=activity`} className={MORE}>{m("seeAll")}</Link>}>
        {list.length === 0 ? <p className="m-0 text-fg-muted">{m("noRuns")}</p> : (
          <div className="flex flex-col">
            {list.map((run) => {
              const chat = chats.find((c) => c.id === run.chatId)
              const failed = run.state === "failed"
              const when = run.state === "running" ? t("agent.work.running") : formatAge(run.endedAt ?? run.startedAt ?? now, now)
              return (
                <Link key={run.turnId} to={`/chat/${run.chatId}${run.messageId ? `?at=${run.messageId}` : ""}`} className={cx(sideRowStyles.press, "justify-between")}>
                  <span className="min-w-0 truncate">{chat ? chatTitle(chat) : t("agent.work.deletedChat")}</span>
                  <span className={cx("flex-none text-small", failed ? "text-danger" : "text-fg-muted")}>{failed ? `${m("failed")} · ${when}` : when}</span>
                </Link>
              )
            })}
          </div>
        )}
      </SideGroup>
    </SidePanel>
  )
}
