import { AgentFace, type SelectOption } from "@zorel/ui"

interface Choice { id: string; name: string; title?: string | null; color?: string | null }

/** The agents as options of a `Select` or `SelectField`: face, name and role, the same wherever one is picked. `all` is the whole list, which gives a face with no colour of its own the one it has elsewhere. */
export const agentOptions = (agents: readonly Choice[], all: readonly Choice[] = agents): SelectOption[] =>
  agents.map((a) => ({ id: a.id, label: a.name, hint: a.title || undefined, mark: <AgentFace name={a.name} color={a.color ?? null} position={Math.max(0, all.findIndex((x) => x.id === a.id))} size={20} /> }))
