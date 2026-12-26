// What a person changes on a proposed agent before Create: anything the creation form holds. The edited form stays on the
// card; Create sends one override per proposed agent with only what changed (empty: the proposal stands).
import { createPayload, type Fields } from "../../agents/new-agent/rules"
import { powersCount } from "../../agents/rules"
import type { Access } from "../model-picker/access"
import { modelName } from "./labels"
import type { Approval, ModelInfo } from "../types"

/** One agent of a Builder proposal, as the engine sent it. */
export type ProposedAgent = Extract<NonNullable<Approval["proposal"]>, { kind: "create" }>["agents"][number]

/** A proposal as the creation form shows it, nothing narrowed: what is on screen is what Create makes. */
export const fieldsOfProposal = ({ name, title, description, instructions, model, access, permissions }: ProposedAgent): Fields => ({
  name, title, description, instructions, model, access,
  effort: null,
  web: permissions.web,
  browser: permissions.browser,
  grants: permissions.grants
})

/** What the agent will hold with these fields; what the form does not show (always allowed) stays as proposed. */
const madeOf = (draft: ProposedAgent, fields: Fields) => {
  const { permissions, ...rest } = createPayload(fields)
  return { ...rest, permissions: { ...permissions, always: draft.permissions.always } }
}

/** The override the engine takes for one agent: only what was edited. */
export function overrideOf(draft: ProposedAgent, edit: Fields | undefined): Record<string, unknown> {
  if (!edit) return {}
  const before: Record<string, unknown> = madeOf(draft, fieldsOfProposal(draft))
  return Object.fromEntries(Object.entries(madeOf(draft, edit)).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(before[key])))
}

const ACCESS_KEYS = { workspace: "access.workspace", ask: "access.ask", full: "access.full" } as const
export const accessKey = (access: Access) => ACCESS_KEYS[access]

/** What a card says of an agent as it will be created: its model, its access level and how many permissions it has. */
export function factsOf(draft: ProposedAgent, fields: Fields, models: ReadonlyArray<Pick<ModelInfo, "id" | "name">>) {
  return { model: modelName(fields.model, models), access: fields.access, powers: powersCount(madeOf(draft, fields).permissions) }
}
