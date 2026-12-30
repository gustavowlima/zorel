// One agent as a row of the list's table: its face and name, role (under the name where its column has no room), where it works (where-menu.tsx), its model, what it does now (Watch takes you to the chat it works in) and its ⋯ (Export, Archive or
// Restore, Delete: never on the only teammate, which every chat needs).
import { t } from "@zorel/i18n"
import { AgentFace, IconButton, Menu, type MenuEntry } from "@zorel/ui"
import { More } from "@zorel/icons"
import type { ReactNode } from "react"
import { modelLabel, type ChatStatus } from "./data"
import { exportAgent } from "./transfer"
import type { Agent, ModelInfo } from "./types"
import { Row } from "./rows"
import { Table } from "./table"
import { Now } from "./ui"

/** The status of an agent, when it is doing something: the chat it works in. */
export const statusOf = (agent: Agent, statuses: readonly ChatStatus[]) => statuses.find((s) => s.agentId === agent.id || s.agentIds?.includes(agent.id))

/** What the "Now" cell says, and in which tone: waiting on you, working, or free. */
const nowOf = (status: ChatStatus | undefined) =>
  status?.state === "waiting" ? { tone: "warning" as const, text: t("agents.waitingYou") }
  : status?.state === "running" ? { tone: "accent" as const, text: status.label || t("agents.workingNow") }
  : { tone: "success" as const, text: t("agents.available") }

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
  const model = modelLabel(agent.model, models)
  const items: MenuEntry[] = [
    { id: "export", label: t("agent.export") },
    ...(only ? [] : [{ id: "archive", label: archived ? t("agent.restoreArchived") : t("agent.archive") }, { id: "delete", label: t("agent.deleteAction"), danger: true }])
  ]
  const onAction = (id: string) => (id === "export" ? exportAgent(agent) : id === "archive" ? onArchive(agent, !archived) : onDelete(agent))
  return (
    <Table.Row>
      <Table.Cell>
        <Row.Main to={`/agents/${agent.id}`} aria-label={agent.name}>
          <AgentFace name={agent.name} color={agent.color} position={position} size={32} working={status?.state === "running"} />
          <Row.Text>
            <Row.Name>{agent.name}</Row.Name>
            {agent.title && <Row.Line className="hidden @max-[720px]:block phone:hidden">{agent.title}</Row.Line>}
            <Row.Line className="hidden phone:block">{[agent.title, status ? now.text : ""].filter(Boolean).join(" · ") || now.text}</Row.Line>
          </Row.Text>
        </Row.Main>
      </Table.Cell>
      <Table.Cell hide="s" className="line-clamp-2 text-body leading-body wrap-anywhere text-fg-secondary" title={agent.title}>{agent.title || "—"}</Table.Cell>
      <Table.Cell hide="s">{where}</Table.Cell>
      <Table.Cell hide="m" className="truncate text-small text-fg-secondary" title={model}>{model}</Table.Cell>
      <Table.Cell hide="phone"><Now tone={now.tone}>{now.text}</Now></Table.Cell>
      <Table.Cell end className="flex justify-end">
        {items.length > 0 && <Menu trigger={<IconButton icon={More} label={t("agents.actions", { name: agent.name })} />} items={items} onAction={onAction} />}
      </Table.Cell>
    </Table.Row>
  )
}
