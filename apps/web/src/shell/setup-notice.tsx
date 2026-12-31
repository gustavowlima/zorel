// What is still missing before any agent can answer, said beside the box before a message is written, with the step that
// solves it: an AI to think with (a signed-in account, a key or a local model), then an agent.
import { t } from "@zorel/i18n"
import { Agent, Plug } from "@zorel/icons"
import { Banner } from "@zorel/ui"
import { useNavigate } from "react-router"
import { engine } from "../engine"
import { useOpenNewAgent } from "../screens/agents/new-agent/new-agent-host"
import { entries } from "../screens/chat/model-picker/rules"
import { useResource } from "../state/resource"
import { callable } from "./crew"
import { useShell } from "./store"

export type Missing = "ai" | "agent"

/** null: nothing is missing, or it isn't known yet (a list still loading, or one that failed). An account at its limit is still an AI. */
export function useMissing(): Missing | null {
  const { loaded, agents } = useShell()
  const models = useResource(() => engine.composer.models(), ["agents"]).state
  const accounts = useResource(() => engine.composer.accounts(), ["agents"]).state
  if (models.kind === "ready" && accounts.kind === "ready" && !entries(accounts.data, models.data).some((e) => e.available || e.account?.loggedIn)) return "ai"
  return loaded && callable(agents, null).length === 0 ? "agent" : null
}

/** One line for the message box's `notice`. */
export function SetupNotice({ missing }: { missing: Missing }) {
  const navigate = useNavigate()
  const openNewAgent = useOpenNewAgent()
  const step = {
    ai: { icon: Plug, text: t("setupNotice.ai"), action: t("setupNotice.connectAi"), go: () => navigate("/settings/providers") },
    agent: { icon: Agent, text: t("setupNotice.agent"), action: t("setupNotice.createAgent"), go: () => openNewAgent() }
  }[missing]
  return <Banner action={step.action} onAction={step.go} icon={step.icon} className="min-w-0 flex-1 border-0 bg-transparent p-0 phone:flex-nowrap touch:min-h-9">{step.text}</Banner>
}
