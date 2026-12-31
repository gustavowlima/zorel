// What the composer's menus offer (GPUI `screens/mentions.rs` and the chat's `sources`): the agents a chat can call (its
// members first, with their title or model beside them, then the others, who join when the message is sent), then the
// teams; the skills in the chat's reach; and the commands.
import { t } from "@zorel/i18n"
import { handleOf } from "../../../shell/crew"
import { callable, teamsIn, type MenuOption, type MentionAgent, type MentionTeam } from "./rules"
import { modelName, providerLabel, splitModel, type ModelInfoLike } from "../model-picker/rules"

/** Agents (members first) and teams, for @. `members` is the chat's agents; undefined on Home, where no one is outside. */
export function people(
  agents: readonly MentionAgent[],
  teams: readonly MentionTeam[],
  projectId: string | null,
  members: readonly string[] | undefined,
  models: readonly ModelInfoLike[] = []
): MenuOption[] {
  const all = callable(agents)
  const isMember = (id: string) => members === undefined || members.includes(id)
  const inside = all.filter((a) => isMember(a.id))
  if (members) inside.sort((a, b) => members.indexOf(a.id) - members.indexOf(b.id))
  const position = (a: MentionAgent) => agents.findIndex((x) => x.id === a.id)
  const face = (a: MentionAgent) => ({ kind: "face", name: a.name, color: a.color ?? null, position: position(a) }) as const
  const own = inside.map(
    (a): MenuOption => ({
      id: handleOf(a.name),
      label: a.name,
      hint: a.title ? a.title : `${providerLabel(splitModel(a.model)[0])} · ${modelName(a.model, models)}`,
      mark: face(a)
    })
  )
  const outside = all.filter((a) => !isMember(a.id)).map((a): MenuOption => ({ id: handleOf(a.name), label: a.name, hint: t("composer.addToChat"), mark: face(a) }))
  const crews = teamsIn(teams, projectId).map(
    (team): MenuOption => ({ id: team.handle, label: team.name, hint: t("teams.option", { count: team.agentIds.length }), mark: { kind: "icon", icon: "users" } })
  )
  return [...own, ...outside, ...crews]
}

/** The memories that are skills (a Memory of the contract fits). */
export interface SkillLike {
  title: string
  scope: string
  kind: string
  state: string
}

/** Active skills in reach of these scopes (the person, the project, the chat's agents), for $. */
export function skills(memories: readonly SkillLike[], scopes: readonly string[]): MenuOption[] {
  return memories
    .filter((m) => m.kind === "skill" && m.state === "active" && scopes.includes(m.scope))
    .map((m): MenuOption => ({ id: handleOf(m.title), label: m.title, mark: { kind: "icon", icon: "layers" } }))
}

/** The scopes whose skills a chat can use: the person's, its project's and each of its agents'. */
export const skillScopes = (projectId: string | null, agentIds: readonly string[]): string[] => ["user", ...(projectId ? [`project:${projectId}`] : []), ...agentIds.map((a) => `agent:${a}`)]
