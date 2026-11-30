// The team's form: its name (its @handle shows as typed), where it lives (only when it is made), who is in it and in what
// order. Members are only the agents in its reach; a save sends those, in order, and shows a refusal's words.
import { t } from "@zorel/i18n"
import { AgentFace, Button, Dialog, Field, Select, SortableList, Switch } from "@zorel/ui"
import { useState } from "react"
import { engine } from "../../engine"
import { handleOf, TEAM_MAX, teamMembers, teamReach, toggleMember } from "./rules.ts"
import type { Agent, AgentTeam, Project } from "./types.ts"
import { refusal } from "./ui.tsx"

export function TeamEditor({ team, agents, projects, startProject = null, onClose, onSaved }: {
  /** The team edited (undefined: a new one, which lives in `startProject`). */
  team?: AgentTeam
  agents: readonly Agent[]
  projects: readonly Project[]
  startProject?: string | null
  onClose: () => void
  onSaved: () => void
}) {
  const [name, setName] = useState(team?.name ?? "")
  const [project, setProject] = useState<string | null>(team ? team.projectId : startProject)
  const [ids, setIds] = useState<string[]>(team ? [...team.agentIds] : [])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const reach = teamReach(agents, project)
  const members = teamMembers({ agentIds: ids }, reach)
  const canSave = !busy && name.trim() !== "" && ids.length <= TEAM_MAX
  const handle = name.trim() === "" ? undefined : t("teams.handle", { handle: handleOf(name) })

  // Where a new team lives: members out of reach leave.
  const setScope = (next: string | null) => {
    setProject(next)
    const inReach = teamReach(agents, next).map((a) => a.id)
    setIds((current) => current.filter((id) => inReach.includes(id)))
  }
  // The members in a new order; those out of reach keep their place at the end.
  const reorder = (keys: string[]) => setIds([...keys, ...ids.filter((id) => !keys.includes(id))])

  const save = async () => {
    if (!canSave) return
    setBusy(true)
    setError(null)
    try {
      if (team) await engine.agents.updateTeam(team.id, { name: name.trim(), agentIds: members })
      else await engine.agents.createTeam({ projectId: project, name: name.trim(), agentIds: members })
      onSaved()
      onClose()
    } catch (e) {
      setError(refusal(e, t("teams.saveFailed")))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog title={team ? t("teams.edit", { name: team.name }) : t("teams.new")} isOpen onClose={onClose} width={640}>
      <Field label={t("teams.name")} description={handle} value={name} onChange={setName} autoFocus />
      {!team && projects.length > 0 && (
        <Select label={t("teams.scope")} value={project ?? ""} onChange={(id) => setScope(id === "" ? null : id)} options={[{ id: "", label: t("teams.global") }, ...projects.map((p) => ({ id: p.id, label: p.name }))]} />
      )}
      <div className="ag-section">
        <h3 className="ag-section-title">{t("teams.members")}</h3>
        {reach.length === 0 ? (
          <p className="ag-hint">{t("teams.none")}</p>
        ) : (
          <div className="ag-members">
            {reach.map((a) => (
              <Switch key={a.id} isSelected={ids.includes(a.id)} onChange={(on) => setIds(toggleMember(ids, a.id, on))}>
                <AgentFace color={a.color} position={agents.indexOf(a)} size={20} />
                {a.name}
                {a.title && <span className="ag-hint">{a.title}</span>}
              </Switch>
            ))}
          </div>
        )}
      </div>
      {members.length > 1 && (
        <div className="ag-section">
          <h3 className="ag-section-title">{t("teams.order")}</h3>
          <p className="ag-hint">{t("teams.orderHint")}</p>
          <SortableList
            label={t("teams.order")}
            items={members.map((id) => reach.find((a) => a.id === id)!)}
            getKey={(a) => a.id}
            gripLabel={(a) => t("teams.move", { name: a.name })}
            onReorder={reorder}
          >
            {(a) => (
              <>
                <AgentFace color={a.color} position={agents.indexOf(a)} size={20} />
                <span>{a.name}</span>
              </>
            )}
          </SortableList>
        </div>
      )}
      {error && <p className="ag-error" role="alert">{error}</p>}
      <div className="ag-actions">
        <Button onPress={onClose}>{t("common.cancel")}</Button>
        <Button variant="primary" isDisabled={!canSave} onPress={() => void save()}>{team ? t("teams.save") : t("teams.create")}</Button>
      </div>
    </Dialog>
  )
}
