// What a person changes on a proposed agent before Create ("Edit first", GPUI `proposal.rs` Edit): its model and what it
// may reach. The edits stay on the card; Create sends one override per proposed agent (absent: the proposal stands).
import type { AgentPermissions } from "@zorel/client"
import { powersCount } from "../../agents/rules"
import type { Access } from "../model-picker/access"
import type { ModelChoice } from "../model-picker/rules"
import { modelName } from "./labels"
import type { Approval, ModelInfo } from "../types"

/** One agent of a Builder proposal, as the engine sent it. */
export type ProposedAgent = Extract<NonNullable<Approval["proposal"]>, { kind: "create" }>["agents"][number]

export interface DraftEdit {
  model?: ModelChoice
  access?: Access
  permissions?: AgentPermissions
}

/** One proposed agent as the engine sent it (the fields an edit can change). */
interface Proposed {
  model: string
  access: Access
  permissions: AgentPermissions
}

/** The override the engine takes for one agent: only what was edited. */
export function overrideOf(edit: DraftEdit | undefined): Record<string, unknown> {
  if (!edit) return {}
  return {
    ...(edit.model ? { model: edit.model.model, accountId: edit.model.accountId, effort: edit.model.effort } : {}),
    ...(edit.access ? { access: edit.access } : {}),
    ...(edit.permissions ? { permissions: edit.permissions } : {})
  }
}

/** One override per proposed agent, in the proposal's order. */
export const overridesOf = (count: number, edits: ReadonlyArray<DraftEdit | undefined>): Array<Record<string, unknown>> => Array.from({ length: count }, (_, i) => overrideOf(edits[i]))

const ACCESS_KEYS = { workspace: "access.workspace", ask: "access.ask", full: "access.full" } as const
export const accessKey = (access: Access) => ACCESS_KEYS[access]

/** What a card says of an agent as it will be created: its model, its access level and how many permissions it has. */
export function factsOf(draft: Proposed, edit: DraftEdit | undefined, models: ReadonlyArray<Pick<ModelInfo, "id" | "name">>) {
  const permissions = edit?.permissions ?? draft.permissions
  return { model: modelName(edit?.model?.model ?? draft.model, models), access: edit?.access ?? draft.access, powers: powersCount(permissions) }
}
