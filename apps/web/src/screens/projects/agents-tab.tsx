// The Agents tab: the agents placed in the project (spec 041; each opens its page, Remove takes one out and the agent
// stays on the Agents screen; "New agent" makes one and puts it here). At most 8 can be added; the list holds only ids
// that still name a teammate.
import { t } from "@zorel/i18n"
import { AgentFace, Button, EmptyState, IconButton, Menu } from "@zorel/ui"
import { More } from "@zorel/icons"
import { useState } from "react"
import { useNavigate } from "react-router"
import { engine } from "../../engine"
import { InviteAgentsDialog } from "../agents/invite-agents"
import { NewAgentMenu } from "../agents/new-agent-menu"
import { List, Row } from "../agents/rows"
import { m } from "./messages"
import { Block, ErrorText } from "./parts"
import { addable, liveAddedIds, PROJECT_AGENTS_MAX, withoutProjectAgent } from "./rules"
import type { Agent, Project } from "./types"
import type { ProjectData } from "./use-project-data"

export function AgentsTab({ project, data, onChanged }: { project: Project; data: ProjectData; onChanged: () => void }) {
  const navigate = useNavigate()
  const [error, setError] = useState(false)
  const [inviting, setInviting] = useState(false)
  const agents = data.agents
  const addedIds = liveAddedIds(project.agentIds, agents)
  const added = addedIds.flatMap((id) => agents.find((a) => a.id === id) ?? [])
  const candidates = agents.filter((a) => addable(a) && !addedIds.includes(a.id))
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
    <List.Item key={a.id}>
      <Row>
        <Row.Main onClick={() => navigate(`/agents/${a.id}`)}>
          <AgentFace name={a.name} color={a.color} position={agents.indexOf(a)} size={36} />
          <Row.Text>
            <Row.Name>{a.name}</Row.Name>
            {a.title && <Row.Line>{a.title}</Row.Line>}
          </Row.Text>
        </Row.Main>
        <Menu trigger={<IconButton icon={More} label={t("agents.actions", { name: a.name })} />} items={[{ id: "remove", label: t("project.removeAgent"), danger: true }]} onAction={() => void save(withoutProjectAgent(addedIds, a.id))} />
      </Row>
    </List.Item>
  )
  return (
    <Block
      title={t("project.ownAgents")}
      bar={<>
        {full ? (
          <span className="text-fg-muted">{m("addFull", { max: PROJECT_AGENTS_MAX })}</span>
        ) : (
          candidates.length > 0 && <Button variant="secondary" onPress={() => setInviting(true)}>{t("project.addAgent")}</Button>
        )}
        <NewAgentMenu project={project.id} style="secondary" />
      </>}
    >
      {error && <ErrorText>{t("project.crewFailed")}</ErrorText>}
      {added.length === 0 ? (
        <EmptyState scene="agents" title={t("project.ownAgentsEmpty")} hint={t("project.ownAgentsHint")} />
      ) : (
        <List>{added.map(row)}</List>
      )}
      {inviting && (
        <InviteAgentsDialog
          agents={agents}
          candidates={candidates}
          room={PROJECT_AGENTS_MAX - addedIds.length}
          onInvite={async (ids) => {
            await engine.projects.update(project.id, { agentIds: [...addedIds, ...ids] })
            onChanged()
            return undefined
          }}
          onClose={() => setInviting(false)}
        />
      )}
    </Block>
  )
}
