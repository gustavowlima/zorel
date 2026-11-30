// One agent as a row of a group: its face, what it does, its tags (what differs from the default), its model, Watch while it
// works and its ⋯ (Export, Archive or Restore, Delete: never on the only teammate, which every chat needs).
import { t, type MessageKey } from "@zorel/i18n"
import { AgentFace, IconButton, Menu, type MenuEntry } from "@zorel/ui"
import { MoreHorizontal } from "lucide-react"
import { Link } from "react-router"
import { modelLabel, type ChatStatus } from "./data.ts"
import { isZorel, rowLine } from "./rules.ts"
import { exportAgent } from "./transfer.tsx"
import type { Agent, ModelInfo } from "./types.ts"
import { Tag } from "./ui.tsx"

const ACCESS_KEY: Record<Agent["access"], MessageKey> = { workspace: "access.workspace", ask: "access.ask", full: "access.full" }
const ACCESS_HINT: Record<Agent["access"], MessageKey> = { workspace: "access.workspaceHint", ask: "access.askHint", full: "access.fullHint" }

/** The status of an agent, when it is doing something: the chat it works in. */
export const statusOf = (agent: Agent, statuses: readonly ChatStatus[]) => statuses.find((s) => s.agentId === agent.id || s.agentIds?.includes(agent.id))

export function AgentRow({ agent, position, status, models, only, onArchive, onDelete }: {
  agent: Agent
  /** Its place in the agents' order: the hue it wears when nobody chose one. */
  position: number
  status: ChatStatus | undefined
  models: readonly ModelInfo[]
  /** The only teammate: no archive, no delete. */
  only: boolean
  onArchive: (agent: Agent, archived: boolean) => void
  onDelete: (agent: Agent) => void
}) {
  const zorel = isZorel(agent)
  const archived = agent.archivedAt !== null
  const waiting = status?.state === "waiting"
  const line = rowLine(agent, status?.label, t("agents.zorelDescription"))
  const items: MenuEntry[] = [
    ...(zorel ? [] : [{ id: "export", label: t("agent.export") }]),
    ...(only || zorel ? [] : [{ id: "archive", label: archived ? t("agent.restoreArchived") : t("agent.archive") }, { id: "delete", label: t("agent.deleteAction"), danger: true }])
  ]
  const onAction = (id: string) => (id === "export" ? exportAgent(agent) : id === "archive" ? onArchive(agent, !archived) : onDelete(agent))
  return (
    <div className="ag-row">
      <Link to={`/agents/${agent.id}`} className="ag-row-main" aria-label={agent.name}>
        <AgentFace color={agent.color} position={position} size={32} />
        <span className="ag-row-text">
          <span className="ag-row-name">{agent.name}</span>
          <span className={`ag-row-line${waiting ? " ag-row-line-wait" : ""}`}>{line}</span>
        </span>
      </Link>
      <div className="ag-row-tail">
        {!zorel && agent.failover.length > 0 && <Tag hint={t("builder.fallbacksHint")}>{t("builder.fallbacks", { count: agent.failover.length })}</Tag>}
        {!zorel && agent.access !== "workspace" && <Tag hint={t(ACCESS_HINT[agent.access])}>{t("builder.accessIs", { access: t(ACCESS_KEY[agent.access]) })}</Tag>}
        <Tag>{modelLabel(agent.model, models)}</Tag>
        {status && <Link to={`/chat/${status.chatId}`} className="zr-button zr-button-secondary zr-size-sm">{t("agent.work.watch")}</Link>}
        {items.length > 0 ? (
          <Menu trigger={<IconButton icon={MoreHorizontal} label={t("agents.actions", { name: agent.name })} />} items={items} onAction={onAction} />
        ) : (
          <span style={{ width: "var(--control-h-sm)" }} aria-hidden />
        )}
      </div>
    </div>
  )
}
