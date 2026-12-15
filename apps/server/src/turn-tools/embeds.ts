// What the doc and board agent tools share about embeds: the words for a resolved one and the "may it be embedded" check.
import type { ArtifactRef, ResolvedRef } from "@zorel/contracts/refs"
import { Effect } from "effect"
import type { TurnToolCtx } from "./context.ts"
import { ToolRefusal } from "./tool-effects.ts"

/** `Title (kind) [state]`; a denied one has no title: nothing leaks. */
export const embedWords = (r: ResolvedRef): string =>
  r.state === "ok" ? `${r.title ?? "untitled"} (${r.kind ?? "?"}) [ok]` : `(${r.kind ?? "unknown"}) [${r.state}]`

const NOT_EMBEDDABLE: Readonly<Record<string, string>> = {
  denied: "That artifact was not found, or you may not open it.", // same words as a missing one: existence does not leak
  not_found: "That artifact was not found, or you may not open it.",
  unreachable: "That artifact could not be reached right now; try again.",
  unsupported_origin: "That artifact lives on another server, which cannot be embedded yet."
}

/** The agent may only embed what its user can read: every ref goes through the RefResolver before the ops are applied. */
export const checkEmbeds = (ctx: TurnToolCtx, self: string, noun: "document" | "board", refs: ReadonlyArray<ArtifactRef>) =>
  Effect.gen(function* () {
    if (!refs.length) return
    if (!ctx.ports.refs) return yield* new ToolRefusal({ message: "Embedding is not available from this chat yet." })
    if (refs.some((r) => r.artifact === self && !r.origin)) return yield* new ToolRefusal({ message: `A ${noun} cannot embed itself.` })
    const bad = (yield* ctx.ports.refs.resolve(ctx, refs)).find((a) => a.state !== "ok")
    if (bad) return yield* new ToolRefusal({ message: NOT_EMBEDDABLE[bad.state] ?? "That artifact cannot be embedded." })
  })
