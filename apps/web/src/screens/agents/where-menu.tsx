// "Where it works" (spec 041): an agent acts only in the channels and projects it was added to. The cell says how many
// ("3 channels · 1 project", "Nowhere yet"); pressing it lists every channel and project, ticked where the agent is, and
// a choice adds it there or takes it out (a full one, 8 agents, can't take more).
import { t } from "@zorel/i18n"
import { Menu, cx } from "@zorel/ui"
import { ChevronDown, Folder, Hash } from "@zorel/icons"
import { useState } from "react"
import { Button as AriaButton } from "react-aria-components"
import { engine } from "../../engine"
import { chatTitle } from "../../shell/labels"
import { type Places, toggled } from "./rules"
import type { Agent, Chat, Project } from "./types"

/** The places in a few words: "2 channels · 1 project", or "Nowhere yet". */
export function placesText({ channels, projects }: Places): string {
  const parts = [
    channels.length === 0 ? "" : channels.length === 1 ? t("agents.channelsOne") : t("agents.channelsMany", { count: channels.length }),
    projects.length === 0 ? "" : projects.length === 1 ? t("agents.projectsOne") : t("agents.projectsMany", { count: projects.length })
  ].filter((p) => p !== "")
  return parts.length > 0 ? parts.join(" · ") : t("agents.nowhere")
}

/** Quiet text that opens the places; the -8px margin keeps its words on the column header's line. */
const WHERE = cx(
  "-ml-2 inline-flex max-w-[calc(100%+(var(--spacing)*2))] cursor-default items-center gap-1 rounded-item border-0 bg-transparent px-2 py-0.5 text-small text-fg-muted outline-none",
  "transition-[background-color,color,transform] duration-(--dur-fast) data-[hovered]:bg-hover data-[hovered]:text-fg data-[focus-visible]:ring-2 data-[focus-visible]:ring-border-focus data-[pressed]:scale-[0.98] motion-reduce:transform-none"
)

/** A long title kept to one menu line (the menu sizes to its widest item). */
const short = (text: string) => (text.length > 40 ? `${text.slice(0, 39).trimEnd()}…` : text)

export function WhereMenu({ agent, places, channels, projects, onFailed, label }: {
  /** What the button says in place of the count. */
  label?: string
  agent: Agent
  places: Places
  /** Every channel outside projects (top-level chats). */
  channels: readonly Chat[]
  projects: readonly Project[]
  onFailed: (message: string) => void
}) {
  const [busy, setBusy] = useState(false)
  const inChannel = (c: Chat) => places.channels.some((x) => x.id === c.id)
  const inProject = (p: Project) => places.projects.some((x) => x.id === p.id)
  const items = [
    ...(channels.length > 0 ? [{ type: "section" as const, label: t("nav.channels") }] : []),
    ...channels.map((c) => ({ id: `chat:${c.id}`, label: short(chatTitle(c)), icon: Hash, checked: inChannel(c), disabled: busy || (!inChannel(c) && toggled(c.agentIds, agent.id) === null) })),
    ...(projects.length > 0 ? [{ type: "section" as const, label: t("nav.projects") }] : []),
    ...projects.map((p) => ({ id: `project:${p.id}`, label: short(p.name), icon: Folder, checked: inProject(p), disabled: busy || (!inProject(p) && toggled(p.agentIds, agent.id) === null) }))
  ]
  // The lists reload when the engine says chats or projects changed.
  const toggle = async (key: string) => {
    const [kind, id] = key.split(/:(.*)/s) as [string, string]
    const chat = kind === "chat" ? channels.find((c) => c.id === id) : undefined
    const project = kind === "project" ? projects.find((p) => p.id === id) : undefined
    const next = toggled(chat?.agentIds ?? project?.agentIds ?? [], agent.id)
    if (next === null || (!chat && !project)) return
    setBusy(true)
    try {
      if (chat) await engine.panels.setTeam(chat.id, next)
      else await engine.projects.update(id, { agentIds: next })
    } catch (e) {
      console.error("where it works:", e)
      onFailed(t("agents.whereFailed"))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Menu
      trigger={
        <AriaButton className={WHERE} aria-label={`${t("agents.whereLabel", { name: agent.name })}: ${placesText(places)}`}>
          <span className="truncate text-left">{label ?? placesText(places)}</span>
          <ChevronDown size={14} className="flex-none" aria-hidden />
        </AriaButton>
      }
      items={items.length > 0 ? items : [{ id: "none", label: t("agents.whereNone"), disabled: true }]}
      lead="icon"
      onAction={(key) => void toggle(key)}
    />
  )
}
