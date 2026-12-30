// One agent as a row of the list's cards: its face, name and role, what it does now (or what it did last), its model, where
// it works (where-menu.tsx) and its ⋯ (Export, Archive or Restore, Delete: never on the only teammate, which every chat needs).
// Pressing the row selects it for the inspector (on a phone, and without `onSelect`, it opens the agent's page).
import { t } from "@zorel/i18n"
import { AgentFace, IconButton, Menu, type MenuEntry, cx } from "@zorel/ui"
import { More } from "@zorel/icons"
import type { ReactNode } from "react"
import { modelLabel, type ChatStatus } from "./data"
import { m } from "./messages"
import { exportAgent } from "./transfer"
import type { Agent, ModelInfo } from "./types"
import { Row } from "./rows"

/** The status of an agent, when it is doing something: the chat it works in, one that waits on you before one it works in. */
export const statusOf = (agent: Agent, statuses: readonly ChatStatus[]) => {
  const mine = statuses.filter((s) => s.agentId === agent.id || s.agentIds?.includes(agent.id))
  return mine.find((s) => s.state === "waiting") ?? mine.find((s) => s.state === "running") ?? mine[0]
}

export interface AgentActions {
  /** The only teammate: no archive, no delete. */
  only: boolean
  onArchive: (agent: Agent, archived: boolean) => void
  onDelete: (agent: Agent) => void
}

export function AgentMenu({ agent, only, onArchive, onDelete, variant }: AgentActions & { agent: Agent; variant?: "secondary" }) {
  const archived = agent.archivedAt !== null
  const items: MenuEntry[] = [
    { id: "export", label: t("agent.export") },
    ...(only ? [] : [{ id: "archive", label: archived ? t("agent.restoreArchived") : t("agent.archive") }, { id: "delete", label: t("agent.deleteAction"), danger: true }])
  ]
  const onAction = (id: string) => (id === "export" ? exportAgent(agent) : id === "archive" ? onArchive(agent, !archived) : onDelete(agent))
  return <Menu trigger={<IconButton icon={More} label={t("agents.actions", { name: agent.name })} {...(variant && { variant, size: "md" as const })} />} items={items} onAction={onAction} />
}

export function AgentRow({ agent, position, status, doing, quiet, models, where, selected, onSelect, ...actions }: AgentActions & {
  agent: Agent
  /** Its place in the agents' order: the hue it wears when nobody chose one. */
  position: number
  status: ChatStatus | undefined
  /** What it does now, or what it did last (`quiet`). */
  doing: string
  quiet: boolean
  models: readonly ModelInfo[]
  /** "Where it works", which changes it too. */
  where: ReactNode
  selected: boolean
  onSelect?: ((id: string) => void) | undefined
}) {
  const waiting = status?.state === "waiting"
  const role = agent.title || m("noRole")
  const model = modelLabel(agent.model, models)
  const main = (
    <>
      <AgentFace name={agent.name} color={agent.color} position={position} size={32} working={status?.state === "running"} />
      <Row.Text className="gap-0">
        <Row.Name>{agent.name}</Row.Name>
        <Row.Line>{role}</Row.Line>
        {doing && <Row.Line className="hidden @max-[560px]:block">{doing}</Row.Line>}
      </Row.Text>
    </>
  )
  return (
    <li
      data-selected={selected || undefined}
      className={cx(
        "relative flex min-h-(--row-h) items-center gap-4 px-5 py-2 transition-colors duration-(--dur-fast) hover:bg-hover data-[selected]:bg-hover phone:px-4",
        waiting && "before:absolute before:top-4 before:bottom-4 before:left-0 before:w-0.5 before:rounded-r-full before:bg-warning"
      )}
    >
      <div className="flex w-52 min-w-0 flex-none @max-[560px]:w-auto @max-[560px]:flex-1">
        {onSelect
          ? <Row.Main cover onClick={() => onSelect(agent.id)} aria-label={agent.name}>{main}</Row.Main>
          : <Row.Main cover to={`/agents/${agent.id}`} aria-label={agent.name}>{main}</Row.Main>}
      </div>
      <span className={cx("min-w-0 flex-1 truncate @max-[560px]:hidden", quiet && "text-fg-muted")} title={doing}>{doing}</span>
      <div className="flex w-52 min-w-0 flex-none flex-col items-start text-small text-fg-muted @max-[760px]:hidden">
        <span className="max-w-full truncate" title={model}>{model}</span>
        <span className="relative z-1 max-w-full">{where}</span>
      </div>
      <span className="relative z-1 flex-none"><AgentMenu agent={agent} {...actions} /></span>
    </li>
  )
}
