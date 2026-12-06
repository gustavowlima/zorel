// The card that opens when you rest on an agent's face or name in the chat: who it is (face, name, role), what it does, and the
// three things that change how it works for you (its model, how far it goes without asking, whether it learns). A click opens it.
import { t, type MessageKey } from "@zorel/i18n"
import { AgentFace, Tooltip } from "@zorel/ui"
import { Brain, Cpu, ShieldCheck } from "lucide-react"
import type { ReactNode } from "react"
import { Button as AriaButton } from "react-aria-components"
import { toneOf, useChatCtx } from "../chat-context"
import { modelName } from "../model/labels"

const ACCESS: Record<"workspace" | "ask" | "full", MessageKey> = { workspace: "access.workspace", ask: "access.ask", full: "access.full" }

function AgentCard({ agentId }: { agentId: string }) {
  const ctx = useChatCtx()
  const agent = ctx.agents.find((a) => a.id === agentId)
  if (!agent) return null
  const tone = toneOf(ctx.agents, agent.id)
  const description = agent.description
  return (
    <div className="chat-agent-card">
      <div className="chat-agent-card-head">
        <AgentFace name={tone.name} color={tone.color} position={tone.position} size={36} />
        <span className="chat-agent-card-who">
          <strong>{agent.name}</strong>
          {agent.title ? <span>{agent.title}</span> : null}
        </span>
      </div>
      {description ? <p className="chat-agent-card-about">{description}</p> : null}
      <ul className="chat-agent-card-facts">
        <li><Cpu size={14} strokeWidth={1.6} aria-hidden />{modelName(agent.model, ctx.models)}</li>
        <li><ShieldCheck size={14} strokeWidth={1.6} aria-hidden />{t(ACCESS[agent.access])}</li>
        <li><Brain size={14} strokeWidth={1.6} aria-hidden />{agent.memory === "read" ? t("agent.mem.readShort") : t("agent.mem.learns")}</li>
      </ul>
      <span className="chat-agent-card-open">{t("agent.cardOpen")}</span>
    </div>
  )
}

/** Wraps an agent's face and name: a button that opens the agent, with its card on hover and keyboard focus. Without a known agent it is just its children. */
export function AgentHover({ agentId, children }: { agentId: string | null | undefined; children: ReactNode }) {
  const ctx = useChatCtx()
  if (!agentId || !ctx.agents.some((a) => a.id === agentId)) return <>{children}</>
  return (
    <Tooltip delay={350} className="chat-agent-tip" placement="bottom start" text={<AgentCard agentId={agentId} />}>
      <AriaButton className="chat-who" onPress={() => ctx.actions.openAgent(agentId)}>{children}</AriaButton>
    </Tooltip>
  )
}
