// One agent as a row of the list's table: its face and name, role, where it works (where-menu.tsx), its model, what it does now (Watch takes you to the chat it works in) and its ⋯ (Export, Archive or
// Restore, Delete: never on the only teammate, which every chat needs).
import { t } from "@zorel/i18n"
import { AgentFace, IconButton, Menu, type MenuEntry } from "@zorel/ui"
import { MoreHorizontal } from "lucide-react"
import type { ReactNode } from "react"
import { Link } from "react-router"
import { modelLabel, type ChatStatus } from "./data.ts"
import { exportAgent } from "./transfer.tsx"
import type { Agent, ModelInfo } from "./types.ts"
import { Tag } from "./ui.tsx"

/** The status of an agent, when it is doing something: the chat it works in. */
export const statusOf = (agent: Agent, statuses: readonly ChatStatus[]) => statuses.find((s) => s.agentId === agent.id || s.agentIds?.includes(agent.id))

/** What the "Now" cell says, and in which tone: waiting on you, working, or free. */
const nowOf = (status: ChatStatus | undefined) =>
  status?.state === "waiting" ? { tone: "warning", text: t("agents.waitingYou") }
  : status?.state === "running" ? { tone: "accent", text: status.label || t("agents.workingNow") }
  : { tone: "success", text: t("agents.available") }

export function AgentRow({ agent, position, status, models, where, only, onArchive, onDelete }: {
  agent: Agent
  /** Its place in the agents' order: the hue it wears when nobody chose one. */
  position: number
  status: ChatStatus | undefined
  models: readonly ModelInfo[]
  /** The "Where it works" cell. */
  where: ReactNode
  /** The only teammate: no archive, no delete. */
  only: boolean
  onArchive: (agent: Agent, archived: boolean) => void
  onDelete: (agent: Agent) => void
}) {
  const archived = agent.archivedAt !== null
  const now = nowOf(status)
  const role = agent.title
  const items: MenuEntry[] = [
    { id: "export", label: t("agent.export") },
    ...(only ? [] : [{ id: "archive", label: archived ? t("agent.restoreArchived") : t("agent.archive") }, { id: "delete", label: t("agent.deleteAction"), danger: true }])
  ]
  const onAction = (id: string) => (id === "export" ? exportAgent(agent) : id === "archive" ? onArchive(agent, !archived) : onDelete(agent))
  return (
    <div className="ag-row" role="row">
      <div role="cell" className="ag-cell">
        <Link to={`/agents/${agent.id}`} className="ag-row-main" aria-label={agent.name}>
          <AgentFace name={agent.name} color={agent.color} position={position} size={32} working={status?.state === "running"} />
          <span className="ag-row-name">{agent.name}</span>
        </Link>
      </div>
      <div role="cell" className="ag-cell ag-cell-muted ag-hide-s">{role || "—"}</div>
      <div role="cell" className="ag-cell ag-hide-s">{where}</div>
      <div role="cell" className="ag-cell ag-cell-tags ag-hide-m">
        <Tag>{modelLabel(agent.model, models)}</Tag>
      </div>
      <div role="cell" className="ag-cell ag-now" data-tone={now.tone}>
        <span className="ag-dot" aria-hidden />
        <span className="ag-now-text">{now.text}</span>
      </div>
      <div role="cell" className="ag-cell ag-cell-end">
        {items.length > 0 && <Menu trigger={<IconButton icon={MoreHorizontal} label={t("agents.actions", { name: agent.name })} />} items={items} onAction={onAction} />}
      </div>
    </div>
  )
}
