// The card that opens when you rest on an agent's face or name in the chat: who it is (face, name, role), what it does, and the
// three things that change how it works for you (its model, how far it goes without asking, whether it learns). A click opens it.
import { t, type MessageKey } from "@zorel/i18n"
import { AgentFace, Tooltip, cx } from "@zorel/ui"
import { Brain, Chip, ShieldCheck } from "@zorel/icons"
import type { ReactNode } from "react"
import { BARE, Dot } from "./parts"
import { m } from "../messages"
import { busyAgents } from "../../../shell/order"
import { useShell } from "../../../shell/store"
import { Button as AriaButton } from "react-aria-components"
import { toneOf, useChatCtx } from "../chat-context"
import { accessOf } from "../../agents/rules"
import { modelName } from "../model/labels"

const FACT = "flex items-center gap-2"
const FACT_ICON = "flex-none text-fg-dim"
const ACCESS: Record<"workspace" | "ask" | "full", MessageKey> = { workspace: "access.workspace", ask: "access.ask", full: "access.full" }

function AgentCard({ agentId }: { agentId: string }) {
  const ctx = useChatCtx()
  const { statuses } = useShell()
  const agent = ctx.agents.find((a) => a.id === agentId)
  if (!agent) return null
  const tone = toneOf(ctx.agents, agent.id)
  const description = agent.description
  // Where it works now, here first.
  const at = [...statuses.values()].filter((s) => s.state === "running" && busyAgents(s).includes(agent.id)).sort((a, b) => Number(b.chatId === ctx.chatId) - Number(a.chatId === ctx.chatId))[0]
  const chat = at && ctx.chats.find((c) => c.id === at.chatId)
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center gap-2.5">
        <AgentFace name={tone.name} color={tone.color} position={tone.position} size={36} working={!!at} />
        <span className="flex min-w-0 flex-col">
          <strong className="text-body font-semibold text-fg">{agent.name}</strong>
          {agent.title ? <span className="text-small text-fg-muted">{agent.title}</span> : null}
        </span>
      </div>
      {at ? <span className="flex min-w-0 items-center gap-2 text-small text-success"><Dot className="size-1.5 flex-none" /><span className="truncate">{chat && chat.id !== ctx.chatId ? m("agentWorkingIn", { chat: chat.title }) : m("agentWorkingHere")}</span></span> : null}
      {description ? <p className="m-0 line-clamp-3 text-small leading-small text-fg-secondary">{description}</p> : null}
      <ul className="m-0 flex list-none flex-col gap-1.5 border-t border-border p-0 pt-2.5 text-small text-fg-secondary">
        <li className={FACT}><Chip size={16} className={FACT_ICON} aria-hidden />{modelName(agent.model, ctx.models)}</li>
        <li className={FACT}><ShieldCheck size={16} className={FACT_ICON} aria-hidden />{t(ACCESS[accessOf(agent)])}</li>
        <li className={FACT}><Brain size={16} className={FACT_ICON} aria-hidden />{agent.memory === "read" ? t("agent.mem.readShort") : t("agent.mem.learns")}</li>
      </ul>
      <span className="text-small text-fg-dim">{t("agent.cardOpen")}</span>
    </div>
  )
}

/** Its card, on hover and keyboard focus, over what `children` (a React Aria button) is. */
export function AgentTip({ agentId, children }: { agentId: string; children: ReactNode }) {
  return <Tooltip delay={350} className="w-75 p-3.5" placement="bottom start" text={<AgentCard agentId={agentId} />}>{children}</Tooltip>
}

/** Wraps an agent's face and name: a button that opens the agent, with its card on hover and keyboard focus. Without a known agent it is just its children. */
export function AgentHover({ agentId, children }: { agentId: string | null | undefined; children: ReactNode }) {
  const ctx = useChatCtx()
  if (!agentId || !ctx.agents.some((a) => a.id === agentId)) return <>{children}</>
  return (
    <AgentTip agentId={agentId}>
      <AriaButton className={cx(BARE, "inline-flex cursor-default items-center gap-2 rounded-item text-inherit")} onPress={() => ctx.actions.openAgent(agentId)}>{children}</AriaButton>
    </AgentTip>
  )
}
