// The Overview tab: the project's chats (those that need the person first), the tasks still open and the latest files. What the
// project is, who belongs and its use are on the Details tab (details.tsx).
import type { ArtifactMeta } from "@zorel/client"
import { formatAge, t } from "@zorel/i18n"
import { AgentFace, Button, ListGroup, Note, SettingLink, SettingsCard, Spinner, buttonStyles, cx, iconTileStyles } from "@zorel/ui"
import { useState } from "react"
import { Link, useNavigate } from "react-router"
import { shownOf } from "../../artifacts/shared/shown-title"
import { engine } from "../../engine"
import { isYours, workChat } from "../../shell/rules"
import { useShell } from "../../shell/store"
import { useResource } from "../../state/resource"
import { KIND_ICON } from "../artifacts/kind-icons"
import { BAR_END, FLUSH, Faces } from "./parts"
import { m } from "./messages"
import { groupChats, statusKey, untitled } from "./rules"
import type { Agent, Chat, ChatStatus, Project } from "./types"
import type { ProjectData } from "./use-project-data"

/** The chats a first look shows; the rest come on request. */
const CHATS_SHOWN = 6
const FILES_SHOWN = 3

const LIVE_TEXT: Record<string, string> = { running: "text-fg-muted", waiting: "text-warning", failed: "text-danger" }

// A row of a card: its hover wash runs from edge to edge of the card, the hairlines stay inset.
const ROW = "relative isolate flex min-h-(--row-h) w-full items-center gap-4 py-3 before:absolute before:-inset-x-5 before:inset-y-0 before:-z-1 before:bg-hover before:opacity-0 before:transition-opacity before:duration-(--dur-fast) hover:before:opacity-100 has-[>button:active]:before:opacity-100 motion-reduce:before:transition-none phone:before:-inset-x-4"
/** What opens a row: its hit area covers the whole row. */
const ROW_MAIN = "flex min-w-0 flex-1 cursor-default items-center gap-4 border-0 bg-transparent p-0 text-left [font:inherit] text-inherit outline-none after:absolute after:inset-0"

const chatTitle = (chat: Chat) => (untitled(chat.title) ? t("chat.untitled") : chat.title)

/** What a chat that works or waits says: its state in words ("Ana is working"). */
function statusText(status: ChatStatus, agents: readonly Agent[]): string {
  const name = (id: string | null) => agents.find((a) => a.id === id)?.name ?? ""
  const key = statusKey(status)
  if (key === null) return ""
  if (key === "status.runningMany") return t(key, { agents: new Intl.ListFormat(undefined, { style: "long", type: "conjunction" }).format((status.agentIds ?? []).map(name)) })
  if (key === "status.failed") return t(key)
  return t(key, { agent: name(status.agentId) })
}

export function Overview({ project, data, statuses }: { project: Project; data: ProjectData; statuses: Record<string, ChatStatus> }) {
  return (
    <>
      <Chats project={project} data={data} statuses={statuses} />
      <Tasks project={project} data={data} statuses={statuses} />
      <Files project={project} agents={data.agents} />
    </>
  )
}

function Chats({ project, data, statuses }: { project: Project; data: ProjectData; statuses: Record<string, ChatStatus> }) {
  const navigate = useNavigate()
  const [all, setAll] = useState(false)
  const chats = data.chats.filter((c) => c.projectId === project.id && c.parentId === null)
  const groups = groupChats(chats, statuses)
  const ordered = groups.flatMap((g) => g.chats)
  const now = Date.now()
  return (
    <ListGroup title={m("chats")} count={chats.length} note={chats.length > 1 && m(groups[0]?.group === "needs" ? "needsFirst" : "newestFirst")}>
      <SettingsCard className={FLUSH}>
        {chats.length === 0 && <Note>{t("project.noChats")} {m("firstBatch")}</Note>}
        {(all ? ordered : ordered.slice(0, CHATS_SHOWN)).map((c) => {
          const status = statuses[c.id]
          const live = status && status.state !== "idle" ? status : undefined
          const by = data.agents.find((a) => a.id === c.previewAgentId)?.name
          const preview = c.preview?.replace(/\*\*|`/g, "") // the reply as a line: no bold or code marks
          const line = live ? statusText(live, data.agents) : preview ? (by ? `${by}: ${preview}` : preview) : ""
          return (
            <div key={c.id} className={ROW}>
              <button type="button" className={ROW_MAIN} onClick={() => navigate(`/chat/${c.id}`)}>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate font-medium">{chatTitle(c)}</span>
                  {line && <span className={cx("truncate text-small", live ? LIVE_TEXT[live.state] : "text-fg-muted")}>{line}</span>}
                </span>
                <Faces ids={c.agentIds ?? []} agents={data.agents} className="phone:hidden" />
                <span className="w-14 flex-none text-right text-small text-fg-muted">{formatAge(c.lastAt ?? c.createdAt, now)}</span>
              </button>
            </div>
          )
        })}
      </SettingsCard>
      {!all && ordered.length > CHATS_SHOWN && <Button variant="ghost" size="sm" className="m-2 self-start" onPress={() => setAll(true)}>{m("showAll", { n: ordered.length })}</Button>}
    </ListGroup>
  )
}

/** The project's open tasks: who has each, where it stands, and the way to what waits on the person. */
function Tasks({ project, data, statuses }: { project: Project; data: ProjectData; statuses: Record<string, ChatStatus> }) {
  const navigate = useNavigate()
  const { tasks, approvals } = useShell()
  const mine = tasks.filter((task) => task.projectId === project.id && task.closed === null)
  if (mine.length === 0) return null
  const now = Date.now()
  return (
    <ListGroup title={m("tasks")} count={mine.length} action={<Link to="/tasks" className={cx(buttonStyles({ variant: "ghost", size: "sm" }), BAR_END)}>{m("seeTasks")}</Link>}>
      <SettingsCard className={FLUSH}>
        {mine.map((task) => {
          const chat = workChat(task)
          const asked = approvals.find((a) => a.chatId === chat)
          const delivered = isYours(task)
          const run = statuses[chat]?.state
          const state = asked || run === "waiting" ? "taskWaiting" : delivered ? "taskDelivered" : run === "running" ? "taskWorking" : run === "failed" ? "taskFailed" : task.taskChatId ? "taskPaused" : "taskPlanned"
          const agent = data.agents.find((a) => a.id === task.agentId)
          const tone = state === "taskWaiting" || state === "taskDelivered" ? "text-warning" : state === "taskFailed" ? "text-danger" : undefined
          return (
            <div key={task.id} className={ROW}>
              <button type="button" className={ROW_MAIN} onClick={() => navigate(`/chat/${chat}`)}>
                <AgentFace name={agent?.name} color={agent?.color} position={agent ? data.agents.indexOf(agent) : 0} size={28} />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate font-medium phone:line-clamp-2 phone:whitespace-normal">{task.title}</span>
                  <span className="truncate text-small text-fg-muted phone:whitespace-normal">{agent && `${agent.name} · `}<span className={tone}>{m(state)}</span>{` · ${formatAge(task.updatedAt, now)}`}</span>
                </span>
              </button>
              {(asked || delivered) && <Button className="relative flex-none" onPress={() => navigate(`/chat/${asked?.chatId ?? chat}`)}>{m(asked ? "seeRequest" : "seeDelivery")}</Button>}
              {state === "taskWorking" && <Spinner label={m("taskWorking")} className="flex-none border-t-success!" />}
            </div>
          )
        })}
      </SettingsCard>
    </ListGroup>
  )
}

const KIND_NAME: Record<ArtifactMeta["kind"], Parameters<typeof m>[0]> = { document: "kindDocument", sheet: "kindSheet", board: "kindBoard", table: "kindTable", image: "kindImage", pdf: "kindPdf", html: "kindHtml", diagram: "kindDiagram", file: "kindFile" }

function Files({ project, agents }: { project: Project; agents: readonly Agent[] }) {
  const navigate = useNavigate()
  const { state } = useResource(async () => engine.artifacts.list({ project: project.id, trashed: false, limit: FILES_SHOWN }), ["artifacts"], `projects.files:${project.id}`)
  if (state.kind !== "ready" || state.data.length === 0) return null
  const now = Date.now()
  return (
    <ListGroup title={m("files")} action={<Link to="/artifacts" className={cx(buttonStyles({ variant: "ghost", size: "sm" }), BAR_END)}>{m("seeFiles")}</Link>}>
      <SettingsCard className={FLUSH}>
        {state.data.map((file) => {
          const Icon = KIND_ICON[file.kind]
          const by = file.ownerType === "agent" ? agents.find((a) => a.id === file.ownerId)?.name : undefined
          return (
            <SettingLink
              key={file.id}
              lead={<span className={iconTileStyles} data-kind={file.kind}><Icon size={16} aria-hidden /></span>}
              title={shownOf(file)}
              hint={[m(KIND_NAME[file.kind]), by, formatAge(file.updatedAt, now)].filter(Boolean).join(" · ")}
              onPress={() => navigate(`/artifacts/${file.id}`)}
            />
          )
        })}
      </SettingsCard>
    </ListGroup>
  )
}
