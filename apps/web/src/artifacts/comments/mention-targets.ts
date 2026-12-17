// Who can be @mentioned on an artifact: only people and agents that can open it (the server refuses the rest with
// `mention_no_access`, so offering them would only lead to a refusal). The same rule as the share dialog's levels.
import type { ArtifactMeta, ArtifactShare } from "@zorel/client"
import type { Who } from "../shell/use-who"

export interface MentionTarget extends Who {
  readonly kind: "person" | "agent"
}

/** Everyone in `people` and `agents` that has any level: the owner, a share row, or the general level of their kind. */
export function mentionTargets(artifact: Pick<ArtifactMeta, "ownerType" | "ownerId">, share: ArtifactShare | undefined, people: readonly Who[], agents: readonly Who[]): MentionTarget[] {
  const general = { person: share?.workspace ?? "none", agent: share?.agents ?? "none" } as const
  const pick = (kind: MentionTarget["kind"], list: readonly Who[]) =>
    list
      .filter((w) => (artifact.ownerType === kind && artifact.ownerId === w.id) || general[kind] !== "none" || !!share?.rows.some((r) => r.subject === kind && r.id === w.id))
      .map((w): MentionTarget => ({ ...w, kind }))
  return [...pick("person", people), ...pick("agent", agents)]
}
