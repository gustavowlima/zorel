// The team's form: its name (its @handle shows as typed), where it lives (only when it is made), who is in it and in what
// order. Members are only the agents in its reach; a save sends those, in order, and shows a refusal's words.
import { t } from "@zorel/i18n"
import { AgentFace, Button, CheckList, Dialog, Field, SelectField, SortableList, DialogActions } from "@zorel/ui"
import { useState } from "react"
import { engine } from "../../engine"
import { handleOf } from "../../shell/crew"
import { TEAM_MAX, teamMembers, teamReach } from "./rules"
import type { Agent, AgentTeam, Project } from "./types"
import { ErrorText, Hint, refusal } from "./ui"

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
  const reach = teamReach(agents)
  const members = teamMembers({ agentIds: ids }, reach)
  const canSave = !busy && name.trim() !== "" && ids.length <= TEAM_MAX
  const handle = name.trim() === "" ? undefined : t("teams.handle", { handle: handleOf(name) })

  // Where a new team lives; any teammate can be in it (spec 041), so its members stay.
  const setScope = (next: string | null) => setProject(next)
  // The members in a new order; those out of reach keep their place at the end.
  const reorder = (keys: string[]) => setIds([...keys, ...ids.filter((id) => !keys.includes(id))])

  // Ticks keep the order set so far: a new member joins at the end; those out of reach stay where they are.
  const pickMembers = (next: string[]) => {
    const inReach = reach.map((a) => a.id)
    setIds([...ids.filter((id) => !inReach.includes(id) || next.includes(id)), ...next.filter((id) => !ids.includes(id))])
  }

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
    <Dialog title={team ? t("teams.edit", { name: team.name }) : t("teams.new")} isOpen onClose={onClose} size="lg">
      <Field label={t("teams.name")} description={handle} value={name} onChange={setName} autoFocus />
      {!team && projects.length > 0 && (
        <SelectField label={t("teams.scope")} value={project ?? ""} onChange={(id) => setScope(id === "" ? null : id)} options={[{ id: "", label: t("teams.global") }, ...projects.map((p) => ({ id: p.id, label: p.name }))]} />
      )}
      <div className="flex flex-col gap-1.5">
        <span className="zr-field-label">{t("teams.members")}</span>
        {reach.length === 0 ? (
          <p className="zr-field-hint m-0">{t("teams.none")}</p>
        ) : (
          <CheckList
            label={t("teams.members")}
            options={reach.map((a) => ({ id: a.id, name: a.name, hint: a.title || undefined, lead: <AgentFace name={a.name} color={a.color} position={agents.indexOf(a)} size={28} /> }))}
            value={members}
            onChange={pickMembers}
          />
        )}
      </div>
      {members.length > 1 && (
        <div className="flex flex-col gap-2">
          <h3 className="m-0 text-small font-semibold text-fg-secondary">{t("teams.order")}</h3>
          <Hint>{t("teams.orderHint")}</Hint>
          <SortableList
            label={t("teams.order")}
            items={members.map((id) => reach.find((a) => a.id === id)!)}
            getKey={(a) => a.id}
            gripLabel={(a) => t("teams.move", { name: a.name })}
            onReorder={reorder}
          >
            {(a) => (
              <>
                <AgentFace name={a.name} color={a.color} position={agents.indexOf(a)} size={20} />
                <span>{a.name}</span>
              </>
            )}
          </SortableList>
        </div>
      )}
      {error && <ErrorText role="alert">{error}</ErrorText>}
      <DialogActions>
        <Button onPress={onClose}>{t("common.cancel")}</Button>
        <Button variant="primary" isDisabled={!canSave} onPress={() => void save()}>{team ? t("teams.save") : t("teams.create")}</Button>
      </DialogActions>
    </Dialog>
  )
}
