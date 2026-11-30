// The Agents tab: the project's own agents (each opens its page, "New agent" is for this project), then the global ones it
// adds (Remove takes one out; the agent stays on the Agents screen). At most 8 can be added; the list holds only ids that
// still name a global agent.
import { t } from "@zorel/i18n"
import { AgentFace, Button, Menu, Select } from "@zorel/ui"
import { Plus } from "lucide-react"
import { useState } from "react"
import { useNavigate } from "react-router"
import { engine } from "../../engine"
import { m } from "./messages"
import { addable, liveAddedIds, PROJECT_AGENTS_MAX, withProjectAgent, withoutProjectAgent } from "./rules"
import type { Agent, Project } from "./types"
import type { ProjectData } from "./use-project-data"

export function AgentsTab({ project, data, onChanged }: { project: Project; data: ProjectData; onChanged: () => void }) {
  const navigate = useNavigate()
  const [error, setError] = useState(false)
  const agents = data.agents
  const addedIds = liveAddedIds(project.agentIds, agents)
  const own = agents.filter((a) => a.archivedAt === null && a.projectId === project.id)
  const added = addedIds.flatMap((id) => agents.find((a) => a.id === id) ?? [])
  const options = agents.filter((a) => addable(a) && !addedIds.includes(a.id)).map((a) => ({ id: a.id, label: a.name }))
  const full = addedIds.length >= PROJECT_AGENTS_MAX

  const save = async (agentIds: string[]) => {
    try {
      await engine.projects.update(project.id, { agentIds })
      setError(false)
      onChanged()
    } catch (failure) {
      console.error("project agents:", failure)
      setError(true)
    }
  }
  const row = (a: Agent, removable: boolean) => (
    <div key={a.id} className="zr-projects-agent">
      <button type="button" className="zr-projects-agent-open" onClick={() => navigate(`/agents/${a.id}`)}>
        <AgentFace color={a.color} position={agents.indexOf(a)} size={32} />
        <span className="zr-projects-grow"><span className="zr-projects-strong">{a.name}</span><br /><span className="zr-projects-muted">{a.title}</span></span>
      </button>
      {removable && <Menu trigger={<Button variant="ghost" size="sm" aria-label={t("agents.actions", { name: a.name })}>{t("common.more")}</Button>} items={[{ id: "remove", label: t("project.removeAgent"), danger: true }]} onAction={() => void save(withoutProjectAgent(addedIds, a.id))} />}
    </div>
  )
  const project_q = `?project=${encodeURIComponent(project.id)}`
  return (
    <section className="zr-projects-block">
      <div className="zr-projects-bar">
        <h2 className="zr-projects-heading zr-projects-grow">{t("project.ownAgents")}</h2>
        {full ? (
          <span className="zr-projects-muted">{m("addFull", { max: PROJECT_AGENTS_MAX })}</span>
        ) : (
          options.length > 0 && <Select label={t("project.addAgent")} placeholder={t("project.addAgent")} value={null} options={options} onChange={(id) => { const next = withProjectAgent(addedIds, id); if (next) void save(next) }} />
        )}
        <Menu
          trigger={<Button variant="primary" size="sm"><Plus size={14} aria-hidden />{t("nav.newAgent")}</Button>}
          items={[{ id: "builder", label: t("agents.withAi") }, { id: "blank", label: t("agents.blank") }]}
          onAction={(id) => navigate(id === "builder" ? `/agents/builder${project_q}` : `/agents/new${project_q}`)}
        />
      </div>
      {error && <p className="zr-projects-error" role="alert">{t("project.crewFailed")}</p>}
      {own.length + added.length === 0 ? (
        <div className="zr-card zr-projects-empty">
          <strong>{t("project.ownAgentsEmpty")}</strong>
          <span className="zr-projects-muted">{t("project.ownAgentsHint")}</span>
        </div>
      ) : (
        <div className="zr-card zr-projects-rows">{own.map((a) => row(a, false))}{added.map((a) => row(a, true))}</div>
      )}
    </section>
  )
}
