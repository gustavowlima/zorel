// The engine's first-run endpoints (spec 036 phase 2): what this computer already has (the AIs' CLIs, accounts, models),
// signing in and installing, and making the first project and agent.
import { Agent, CliState, ModelInfo, ProviderAccount, SuggestionsSetting } from "@zorel/contracts"
import { Project } from "@zorel/contracts"
import { Schema } from "effect"
import type { Client } from "../client.ts"

/** The agent the first run creates (the engine's NewAgent, the fields the first run sets). */
interface FirstAgent {
  projectId: string | null
  name: string
  title: string
  description: string
  instructions: string
  model: string
  accountId: null
  effort: null
  access: "ask" | "workspace" | "full"
  color: string | null
}

export type CliId = "claude" | "codex" | "antigravity" | "opencode"

export const onboardingApi = (client: Client) => ({
  accounts: () => client.get("/api/accounts", Schema.Array(ProviderAccount)),
  models: () => client.get("/api/models", Schema.Array(ModelInfo)),
  /** The CLIs' versions on this computer (`version` null: not installed). */
  cli: () => client.get("/api/cli", Schema.Array(CliState)),
  /** Installs a CLI from its official source; a failure is an EngineError whose body's `message` says why. */
  install: (id: CliId) => client.post(`/api/cli/${id}/install`, {}, Schema.Unknown),
  /** Starts a sign-in: the page to open in the browser, when the CLI printed one. */
  signIn: (accountId: string) => client.post(`/api/accounts/${encodeURIComponent(accountId)}/login`, {}, Schema.Struct({ url: Schema.NullOr(Schema.String), output: Schema.optional(Schema.String) })),
  createProject: (body: { name: string; brief: string; path: string }) => client.post("/api/projects", body, Project),
  createAgent: (body: FirstAgent) => client.post("/api/agents", body, Agent),
  /** The person's answer to "suggest what to do today". */
  setSuggestions: (enabled: boolean) => client.put("/api/suggestions/setting", { enabled }, SuggestionsSetting)
})
