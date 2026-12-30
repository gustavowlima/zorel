// The Overview tab's main column: the project's chats (those that need the person first), the tasks still open, the latest
// files, and what the project is (instructions, folder, name), read first and edited in place. The side column is side.tsx.
import { type ArtifactMeta, EngineError } from "@zorel/client"
import { formatAge, t } from "@zorel/i18n"
import { AgentFace, Button, Field, Note, SettingLink, SettingsCard, Spinner, buttonStyles, cx } from "@zorel/ui"
import { useEffect, useState } from "react"
import { Link, useNavigate } from "react-router"
import { shownOf } from "../../artifacts/shared/shown-title"
import { engine } from "../../engine"
import { platform } from "../../platform"
import { isYours, workChat } from "../../shell/rules"
import { useShell } from "../../shell/store"
import { useResource } from "../../state/resource"
import { KIND_ICON } from "../artifacts/kind-icons"
import { BAR_END, Block, Body, ErrorText, Faces, Muted } from "./parts"
import { m } from "./messages"
import { folderRefusalKey, groupChats, statusKey, untitled } from "./rules"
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

export function Overview({ project, data, statuses, onSaved }: { project: Project; data: ProjectData; statuses: Record<string, ChatStatus>; onSaved: () => void }) {
  return (
    <Body>
      <Chats project={project} data={data} statuses={statuses} />
      <Tasks project={project} data={data} statuses={statuses} />
      <Files project={project} agents={data.agents} />
      <About project={project} onSaved={onSaved} />
    </Body>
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
    <Block title={m("chats")} bar={chats.length > 1 && <span className="text-small text-fg-muted">{m(groups[0]?.group === "needs" ? "needsFirst" : "newestFirst")}</span>}>
      <SettingsCard className="overflow-hidden">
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
      {!all && ordered.length > CHATS_SHOWN && <Button variant="ghost" size="sm" className="self-start" onPress={() => setAll(true)}>{m("showAll", { n: ordered.length })}</Button>}
    </Block>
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
    <Block title={m("tasks")} bar={<Link to="/tasks" className={cx(buttonStyles({ variant: "ghost", size: "sm" }), BAR_END)}>{m("seeTasks")}</Link>}>
      <SettingsCard className="overflow-hidden">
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
    </Block>
  )
}

const KIND_NAME: Record<ArtifactMeta["kind"], Parameters<typeof m>[0]> = { document: "kindDocument", sheet: "kindSheet", board: "kindBoard", table: "kindTable", image: "kindImage", pdf: "kindPdf", html: "kindHtml", diagram: "kindDiagram", file: "kindFile" }

function Files({ project, agents }: { project: Project; agents: readonly Agent[] }) {
  const navigate = useNavigate()
  const { state } = useResource(async () => engine.artifacts.list({ project: project.id, trashed: false, limit: FILES_SHOWN }), ["artifacts"], `projects.files:${project.id}`)
  if (state.kind !== "ready" || state.data.length === 0) return null
  const now = Date.now()
  return (
    <Block title={m("files")} bar={<Link to="/artifacts" className={cx(buttonStyles({ variant: "ghost", size: "sm" }), BAR_END)}>{m("seeFiles")}</Link>}>
      <SettingsCard className="overflow-hidden">
        {state.data.map((file) => {
          const Icon = KIND_ICON[file.kind]
          const by = file.ownerType === "agent" ? agents.find((a) => a.id === file.ownerId)?.name : undefined
          return (
            <SettingLink
              key={file.id}
              lead={<Icon size={16} aria-hidden style={{ color: `var(--kind-${file.kind}, var(--kind-file))` }} />}
              title={shownOf(file)}
              hint={[m(KIND_NAME[file.kind]), by, formatAge(file.updatedAt, now)].filter(Boolean).join(" · ")}
              onPress={() => navigate(`/artifacts/${file.id}`)}
            />
          )
        })}
      </SettingsCard>
    </Block>
  )
}

/** The project's instructions, folder and name: read first; editing saves what changed, and a folder the engine refuses says why. */
function About({ project, onSaved }: { project: Project; onSaved: () => void }) {
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(project.name)
  const [path, setPath] = useState(project.path ?? "")
  const [brief, setBrief] = useState(project.brief)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const { state: followed } = useResource(() => engine.projects.repository(project.id))
  const repository = followed.kind === "ready" ? followed.data.url : null
  // In a browser the folder is the server's: with a repository to show, it says nothing.
  const showFolder = !(repository && platform.kind === "web")
  const reset = () => {
    setName(project.name)
    setPath(project.path ?? "")
    setBrief(project.brief)
    setError(null)
  }
  // The fields hold this project's data: another project, or one saved elsewhere, fills them again.
  useEffect(reset, [project.id, project.name, project.path, project.brief])
  useEffect(() => { setEditing(false) }, [project.id])
  const dirty = name.trim() !== project.name || path.trim() !== (project.path ?? "") || brief !== project.brief

  const save = async () => {
    const trimmed = name.trim()
    if (trimmed === "" || saving) return
    setSaving(true)
    try {
      await engine.projects.update(project.id, { name: trimmed, brief, path: path.trim() === "" ? null : path.trim() })
      setError(null)
      setEditing(false)
      onSaved()
    } catch (failure) {
      const body = failure instanceof EngineError ? failure.body : undefined
      const key = folderRefusalKey(body)
      const message = typeof body === "object" && body !== null ? (body as { message?: unknown }).message : undefined
      setError(key ? t(key) : typeof message === "string" ? message : t("knowledge.saveFailed"))
    } finally {
      setSaving(false)
    }
  }

  const link = repository && <a className="w-fit text-fg underline decoration-fg-muted underline-offset-2 hover:decoration-fg" href={repository} target="_blank" rel="noreferrer noopener">{repository.replace("https://", "")}</a>
  return (
    <Block title={t("project.about")} bar={!editing && <Button variant="ghost" size="sm" className={BAR_END} onPress={() => setEditing(true)}>{m("edit")}</Button>}>
      {editing ? (
        <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void save() }}>
          <Field label={t("project.name")} value={name} onChange={setName} />
          {showFolder && <Field label={t("workspace.folder")} description={t("workspace.folderHint")} placeholder={t("workspace.folderPlaceholder")} value={path} onChange={setPath} />}
          <Field label={t("project.brief")} description={t("project.briefHint")} multiline value={brief} onChange={setBrief} />
          {error && <ErrorText>{error}</ErrorText>}
          <div className="flex flex-wrap items-center gap-3">
            {dirty && <Button type="submit" isDisabled={saving || name.trim() === ""}>{t("common.save")}</Button>}
            <Button variant="ghost" onPress={() => { reset(); setEditing(false) }}>{dirty ? t("common.cancel") : m("done")}</Button>
            {dirty && <span className="text-small text-fg-muted">{t("project.unsaved")}</span>}
          </div>
        </form>
      ) : (
        <div className="flex flex-col gap-2">
          {project.brief.trim() ? <p className="m-0 max-w-[68ch] whitespace-pre-wrap [overflow-wrap:anywhere]">{project.brief}</p> : <Muted>{m("briefEmpty")}</Muted>}
          <Muted className="text-small">{m("briefRead")}</Muted>
          {link && <Muted className="text-small">{t("project.follows")}: {link}</Muted>}
          {showFolder && project.path && <Muted className="text-small [overflow-wrap:anywhere]">{m("folder")}: <span className="font-mono">{project.path}</span></Muted>}
        </div>
      )}
    </Block>
  )
}
