// The Agents tab: the agents placed in the project (spec 041; each opens its page, Remove takes one out and the agent
// stays on the Agents screen; "New agent" makes one and puts it here). At most 8 can be added; the list holds only ids
// that still name a teammate.
import { t } from "@zorel/i18n"
import { AgentFace, Button, EmptyState, Menu, Select } from "@zorel/ui"
import { useState } from "react"
import { useNavigate } from "react-router"
import { engine } from "../../engine"
import { NewAgentMenu } from "../agents/new-agent-menu"
import { m } from "./messages"
import { addable, liveAddedIds, PROJECT_AGENTS_MAX, withProjectAgent, withoutProjectAgent } from "./rules"
import type { Agent, Project } from "./types"
import type { ProjectData } from "./use-project-data"

export function AgentsTab({ project, data, onChanged }: { project: Project; data: ProjectData; onChanged: () => void }) {
  const navigate = useNavigate()
  const [error, setError] = useState(false)
  const agents = data.agents
  const addedIds = liveAddedIds(project.agentIds, agents)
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
  const row = (a: Agent) => (
    <div key={a.id} className="zr-projects-agent">
      <button type="button" className="zr-projects-agent-open" onClick={() => navigate(`/agents/${a.id}`)}>
        <AgentFace name={a.name} color={a.color} position={agents.indexOf(a)} size={32} />
        <span className="zr-projects-grow"><span className="zr-projects-strong">{a.name}</span><br /><span className="zr-projects-muted">{a.title}</span></span>
      </button>
      <Menu trigger={<Button variant="ghost" size="sm" aria-label={t("agents.actions", { name: a.name })}>{t("common.more")}</Button>} items={[{ id: "remove", label: t("project.removeAgent"), danger: true }]} onAction={() => void save(withoutProjectAgent(addedIds, a.id))} />
    </div>
  )
  return (
    <section className="zr-projects-block">
      <div className="zr-projects-bar">
        <h2 className="zr-projects-heading zr-projects-grow">{t("project.ownAgents")}</h2>
        {full ? (
          <span className="zr-projects-muted">{m("addFull", { max: PROJECT_AGENTS_MAX })}</span>
        ) : (
          options.length > 0 && <Select size="sm" label={t("project.addAgent")} placeholder={t("project.addAgent")} value={null} options={options} onChange={(id) => { const next = withProjectAgent(addedIds, id); if (next) void save(next) }} />
        )}
        <NewAgentMenu project={project.id} style="primary" />
      </div>
      {error && <p className="zr-projects-error" role="alert">{t("project.crewFailed")}</p>}
      {added.length === 0 ? (
        <EmptyState scene="agents" title={t("project.ownAgentsEmpty")} hint={t("project.ownAgentsHint")} />
      ) : (
        <div className="zr-card zr-projects-rows">{added.map(row)}</div>
      )}
    </section>
  )
}
