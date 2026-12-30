// The Overview's side column, no boxes: who works here (faces, each opens its agent), who belongs (team servers) and the
// last 30 days of use.
import { formatCompact, formatCost, t } from "@zorel/i18n"
import { AgentFace, Button, buttonStyles, cx } from "@zorel/ui"
import { Link, useNavigate } from "react-router"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import { m } from "./messages"
import { People } from "./people"
import { BAR_END, Block, Muted } from "./parts"
import { projectCrew, TEAM_SHOWN, usageOf } from "./rules"
import type { Project } from "./types"
import type { ProjectData } from "./use-project-data"

export function OverviewSide({ project, data, onMoreAgents }: { project: Project; data: ProjectData; onMoreAgents: () => void }) {
  const navigate = useNavigate()
  const crew = projectCrew(project.id, project.agentIds, data.agents, data.teams).flatMap((id) => data.agents.find((a) => a.id === id) ?? [])
  return (
    <>
      <Block side title={t("project.team")} bar={<Button variant="ghost" size="sm" className={BAR_END} onPress={onMoreAgents}>{m("manage")}</Button>}>
        {crew.length > 0 && (
          <div className="flex flex-col">
            {crew.slice(0, TEAM_SHOWN).map((a) => (
              <button key={a.id} type="button" aria-label={a.name} className="-mx-2 flex min-h-13 cursor-default items-center gap-3 rounded-control border-0 bg-transparent px-2 py-1.5 text-left [font:inherit] text-inherit transition-colors duration-(--dur-fast) hover:bg-hover active:bg-hover" onClick={() => navigate(`/agents/${a.id}`)}>
                <AgentFace name={a.name} color={a.color} position={data.agents.indexOf(a)} size={28} />
                <span className="flex min-w-0 flex-col">
                  <span className="truncate font-medium">{a.name}</span>
                  {a.title && <span className="truncate text-small text-fg-muted">{a.title}</span>}
                </span>
              </button>
            ))}
            {crew.length > TEAM_SHOWN && <Button variant="ghost" size="sm" className="self-start" onPress={onMoreAgents}>{t("project.moreAgents", { count: crew.length - TEAM_SHOWN })}</Button>}
          </div>
        )}
        <Muted className="text-small">{t("project.teamHint")}</Muted>
      </Block>
      <People project={project} />
      <Usage project={project} />
    </>
  )
}

/** The project's use over the last 30 days, from the usage the engine counts; the Usage screen has the rest. */
function Usage({ project }: { project: Project }) {
  const { state } = useResource(() => engine.usage.days(), ["chats"])
  if (state.kind !== "ready") return null
  const use = usageOf(state.data, project.id, Date.now())
  const figures: Array<[string, string]> = use.turns === 0 ? [] : [[m("usageReplies"), String(use.turns)], [m("usageTokens"), formatCompact(use.tokens)], ...(use.cost === null ? [] : [[m("usageCost"), formatCost(use.cost)] as [string, string]])]
  return (
    <Block side title={m("usageHead")} bar={<Link to="/usage" className={cx(buttonStyles({ variant: "ghost", size: "sm" }), BAR_END)}>{m("usageOpen")}</Link>}>
      {figures.length === 0 ? <Muted className="text-small">{m("usageNone")}</Muted> : (
        <dl className="m-0 flex flex-col gap-2">
          {figures.map(([label, value]) => (
            <div key={label} className="flex justify-between gap-3">
              <dt className="text-fg-muted">{label}</dt>
              <dd className="m-0 tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </Block>
  )
}
