// The Overview tab: the crew's faces, the project's chats, who belongs (team servers), and the project's name, folder and brief.
import { EngineError } from "@zorel/client"
import { formatAge, formatCompact, formatCost, t } from "@zorel/i18n"
import { AgentFace, Button, Field, Note, SettingLink, SettingsCard, cx } from "@zorel/ui"
import { CommentIcon } from "@zorel/icons"
import { useEffect, useState } from "react"
import { useNavigate } from "react-router"
import { engine } from "../../engine"
import { platform } from "../../platform"
import { useResource } from "../../state/resource"
import { People } from "./people"
import { Block, Body, ErrorText, Muted } from "./parts"
import { m } from "./messages"
import { folderRefusalKey, groupChats, projectCrew, statusKey, TEAM_SHOWN, untitled, usageOf } from "./rules"
import type { Agent, Chat, ChatStatus, Project } from "./types"
import type { ProjectData } from "./use-project-data"

// A chat's live state: its dot and the words next to it (a lookup, not a chain).
const LIVE_DOT: Record<string, string> = { running: "bg-accent", waiting: "bg-warning", failed: "bg-danger" }
const LIVE_TEXT: Record<string, string> = { running: "text-accent-text", waiting: "text-warning", failed: "text-danger" }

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

export function Overview({ project, data, statuses, onSaved, onMoreAgents }: { project: Project; data: ProjectData; statuses: Record<string, ChatStatus>; onSaved: () => void; onMoreAgents: () => void }) {
  const navigate = useNavigate()
  const crew = projectCrew(project.id, project.agentIds, data.agents, data.teams).flatMap((id) => data.agents.find((a) => a.id === id) ?? [])
  const chats = data.chats.filter((c) => c.projectId === project.id && c.parentId === null)
  const groups = groupChats(chats, statuses)
  const now = Date.now()
  return (
    <Body>
      {crew.length > 0 && (
        <Block title={t("project.team")}>
          <Muted>{t("project.teamHint")}</Muted>
          <div className="flex flex-wrap gap-1.5">
            {crew.slice(0, TEAM_SHOWN).map((a) => (
              <button key={a.id} type="button" className="inline-flex h-(--control-h-sm) cursor-default items-center gap-1.5 rounded-control border-0 bg-control py-0 pr-2.5 pl-1 font-[inherit] text-inherit transition-colors duration-(--dur-fast) hover:bg-control-hover" onClick={() => navigate(`/agents/${a.id}`)}>
                <AgentFace name={a.name} color={a.color} position={data.agents.indexOf(a)} size={22} />
                {a.name}
              </button>
            ))}
            {crew.length > TEAM_SHOWN && <Button variant="ghost" size="sm" onPress={onMoreAgents}>{t("project.moreAgents", { count: crew.length - TEAM_SHOWN })}</Button>}
          </div>
        </Block>
      )}

      <Block title={t("project.chats")}>
        {chats.length === 0 && <SettingsCard><Note>{t("project.noChats")} {m("firstBatch")}</Note></SettingsCard>}
        {groups.map(({ group, chats: list }) => (
          <div key={group} className="flex flex-col gap-1.5">
            {groups.length > 1 && <h3 className="m-0 flex items-center gap-1.5 text-small font-semibold text-fg-secondary">{m(group)} <span className="rounded-tag bg-control px-1.5 text-label tabular-nums">{list.length}</span></h3>}
            <SettingsCard>
              {list.map((c) => {
                const status = statuses[c.id]
                const live = status && status.state !== "idle" ? status : undefined
                return (
                  <SettingLink
                    key={c.id}
                    lead={live ? <span className={cx("m-[3px] size-2.5 rounded-full", LIVE_DOT[live.state])} aria-hidden /> : <CommentIcon size={16} aria-hidden />}
                    title={chatTitle(c)}
                    end={<span className={cx("max-w-1/2 truncate text-small", live ? LIVE_TEXT[live.state] : "text-fg-muted")}>{live ? statusText(live, data.agents) : formatAge(c.createdAt, now)}</span>}
                    onPress={() => navigate(`/chat/${c.id}`)}
                  />
                )
              })}
            </SettingsCard>
          </div>
        ))}
      </Block>

      <Usage project={project} />
      <People project={project} />
      <About project={project} onSaved={onSaved} />
    </Body>
  )
}

/** The project's use over the last 30 days, from the usage the engine counts; the Usage screen has the rest. */
function Usage({ project }: { project: Project }) {
  const navigate = useNavigate()
  const { state } = useResource(() => engine.usage.days(), ["chats"])
  if (state.kind !== "ready") return null
  const use = usageOf(state.data, project.id, Date.now())
  const figures = use.turns === 0 ? m("usageNone") : [m("usageReplies", { n: use.turns }), m("usageTokens", { n: formatCompact(use.tokens) }), ...(use.cost === null ? [] : [formatCost(use.cost)])].join(" · ")
  return (
    <Block title={m("usageHead")}>
      <SettingsCard>
        <SettingLink title={figures} end={<span className="text-small text-fg-muted">{m("usageOpen")}</span>} onPress={() => navigate("/usage")} />
      </SettingsCard>
    </Block>
  )
}

/** The project's name, folder and brief: saved when changed; a folder the engine refuses says why. */
function About({ project, onSaved }: { project: Project; onSaved: () => void }) {
  const [name, setName] = useState(project.name)
  const [path, setPath] = useState(project.path ?? "")
  const [brief, setBrief] = useState(project.brief)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const { state: followed } = useResource(() => engine.projects.repository(project.id))
  const repository = followed.kind === "ready" ? followed.data.url : null
  const reset = () => {
    setName(project.name)
    setPath(project.path ?? "")
    setBrief(project.brief)
    setError(null)
  }
  // The fields hold this project's data: another project, or one saved elsewhere, fills them again.
  useEffect(reset, [project.id, project.name, project.path, project.brief])
  const dirty = name.trim() !== project.name || path.trim() !== (project.path ?? "") || brief !== project.brief

  const save = async () => {
    const trimmed = name.trim()
    if (trimmed === "" || saving) return
    setSaving(true)
    try {
      await engine.projects.update(project.id, { name: trimmed, brief, path: path.trim() === "" ? null : path.trim() })
      setError(null)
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

  return (
    <Block title={t("project.about")}>
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void save() }}>
        <Field label={t("project.name")} value={name} onChange={setName} />
        {repository && (
          <div className="flex flex-col gap-1.5">
            <span className="zr-field-label">{t("project.follows")}</span>
            <a className="w-fit text-accent-text hover:underline" href={repository} target="_blank" rel="noreferrer noopener">{repository.replace("https://", "")}</a>
          </div>
        )}
        {/* In a browser the folder is the server's: with a repository to show, it says nothing. */}
        {!(repository && platform.kind === "web") && <Field label={t("workspace.folder")} description={t("workspace.folderHint")} placeholder={t("workspace.folderPlaceholder")} value={path} onChange={setPath} />}
        <Field label={t("project.brief")} description={t("project.briefHint")} multiline value={brief} onChange={setBrief} />
        {error && <ErrorText>{error}</ErrorText>}
        {dirty && (
          <div className="flex items-center gap-3">
            <Button variant="primary" size="sm" type="submit" isDisabled={saving || name.trim() === ""}>{t("common.save")}</Button>
            <Button size="sm" onPress={reset}>{t("common.cancel")}</Button>
            <span className="text-fg-muted">{t("project.unsaved")}</span>
          </div>
        )}
      </form>
    </Block>
  )
}
