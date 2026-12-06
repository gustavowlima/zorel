// The Overview tab: the crew's faces, the project's chats, who belongs (team servers), and the project's name, folder and brief.
import { EngineError } from "@zorel/client"
import { formatAge, formatCompact, formatCost, t } from "@zorel/i18n"
import { AgentFace, Button, Field } from "@zorel/ui"
import { MessageCircle } from "lucide-react"
import { useEffect, useState } from "react"
import { Link, useNavigate } from "react-router"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import { People } from "./people"
import { m } from "./messages"
import { folderRefusalKey, groupChats, projectCrew, statusKey, TEAM_SHOWN, untitled, usageOf } from "./rules"
import type { Agent, Chat, ChatStatus, Project } from "./types"
import type { ProjectData } from "./use-project-data"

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
    <div className="zr-projects-body">
      {crew.length > 0 && (
        <section className="zr-projects-block">
          <h2 className="zr-projects-heading">{t("project.team")}</h2>
          <p className="zr-projects-muted">{t("project.teamHint")}</p>
          <div className="zr-projects-chips">
            {crew.slice(0, TEAM_SHOWN).map((a) => (
              <button key={a.id} type="button" className="zr-projects-chip" onClick={() => navigate(`/agents/${a.id}`)}>
                <AgentFace name={a.name} color={a.color} position={data.agents.indexOf(a)} size={22} />
                {a.name}
              </button>
            ))}
            {crew.length > TEAM_SHOWN && <Button variant="ghost" size="sm" onPress={onMoreAgents}>{t("project.moreAgents", { count: crew.length - TEAM_SHOWN })}</Button>}
          </div>
        </section>
      )}

      <section className="zr-projects-block">
        <h2 className="zr-projects-heading">{t("project.chats")}</h2>
        {chats.length === 0 && <div className="zr-card zr-projects-rows"><p className="zr-projects-muted zr-projects-note">{t("project.noChats")} {m("firstBatch")}</p></div>}
        {groups.map(({ group, chats: list }) => (
          <div key={group} className="zr-projects-group">
            {groups.length > 1 && <h3 className="zr-projects-subheading">{m(group)} <span className="zr-projects-count">{list.length}</span></h3>}
            <div className="zr-card zr-projects-rows">
              {list.map((c) => {
                const status = statuses[c.id]
                const live = status && status.state !== "idle" ? status : undefined
                return (
                  <button key={c.id} type="button" className="zr-projects-chat" aria-label={chatTitle(c)} onClick={() => navigate(`/chat/${c.id}`)}>
                    {live ? <span className={`zr-projects-live zr-projects-live-${live.state}`} aria-hidden /> : <MessageCircle size={16} aria-hidden className="zr-projects-muted" />}
                    <span className="zr-projects-grow">{chatTitle(c)}</span>
                    <span className={live ? `zr-projects-state zr-projects-state-${live.state}` : "zr-projects-muted"}>{live ? statusText(live, data.agents) : formatAge(c.createdAt, now)}</span>
                  </button>
                )
              })}
            </div>
          </div>
        ))}
      </section>

      <Usage project={project} />
      <People project={project} />
      <About project={project} onSaved={onSaved} />
    </div>
  )
}

/** The project's use over the last 30 days, from the usage the engine counts; the Usage screen has the rest. */
function Usage({ project }: { project: Project }) {
  const { state } = useResource(() => engine.usage.days(), ["chats"])
  if (state.kind !== "ready") return null
  const use = usageOf(state.data, project.id, Date.now())
  return (
    <section className="zr-projects-block">
      <h2 className="zr-projects-heading">{m("usageHead")}</h2>
      <div className="zr-card zr-projects-rows">
        {use.turns === 0 ? (
          <p className="zr-projects-muted zr-projects-note">{m("usageNone")}</p>
        ) : (
          <p className="zr-projects-note">{[m("usageReplies", { n: use.turns }), m("usageTokens", { n: formatCompact(use.tokens) }), ...(use.cost === null ? [] : [formatCost(use.cost)])].join(" · ")}</p>
        )}
      </div>
      <Link to="/usage" className="zr-button zr-button-link zr-size-sm">{m("usageOpen")}</Link>
    </section>
  )
}

/** The project's name, folder and brief: saved when changed; a folder the engine refuses says why. */
function About({ project, onSaved }: { project: Project; onSaved: () => void }) {
  const [name, setName] = useState(project.name)
  const [path, setPath] = useState(project.path ?? "")
  const [brief, setBrief] = useState(project.brief)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const reset = () => {
    setName(project.name)
    setPath(project.path ?? "")
    setBrief(project.brief)
    setError(null)
  }
  // The fields hold this project's data: another project, or one saved elsewhere, fills them again.
  useEffect(reset, [project.id, project.name, project.path, project.brief]) // eslint-disable-line react-hooks/exhaustive-deps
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
    <section className="zr-projects-block">
      <h2 className="zr-projects-heading">{t("project.about")}</h2>
      <form className="zr-projects-form" onSubmit={(e) => { e.preventDefault(); void save() }}>
        <Field label={t("project.name")} value={name} onChange={setName} />
        <Field label={t("workspace.folder")} description={t("workspace.folderHint")} placeholder={t("workspace.folderPlaceholder")} value={path} onChange={setPath} />
        <Field label={t("project.brief")} description={t("project.briefHint")} multiline value={brief} onChange={setBrief} />
        {error && <p className="zr-projects-error" role="alert">{error}</p>}
        {dirty && (
          <div className="zr-projects-actions">
            <Button variant="primary" size="sm" type="submit" isDisabled={saving || name.trim() === ""}>{t("common.save")}</Button>
            <Button variant="ghost" size="sm" onPress={reset}>{t("common.cancel")}</Button>
            <span className="zr-projects-muted">{t("project.unsaved")}</span>
          </div>
        )}
      </form>
    </section>
  )
}
