// What the tool families share: a refusal in words, and what a write to an artifact leaves on the reply. Handlers are
// Effects all the way; open.ts runs them, in one place.
import type { WorkStep } from "@zorel/contracts/events"
import { Data, Effect } from "effect"
import { textResult } from "#server/connectors/tools"
import type { ToolResult, TurnToolCtx } from "./context"

/** The reason in words an agent reads when a tool cannot do what it asked (not found, view-only, a stale version, a bad argument). */
export class ToolRefusal extends Data.TaggedError("ToolRefusal")<{ readonly message: string }> {}

/** A tool handler: answers with a result, or refuses in words (which becomes an error result). */
export type ToolEffect = Effect.Effect<ToolResult, ToolRefusal>

/**
 * A write to an artifact went through: its step ends and is kept on the reply, with the artifact's id as its args. That is
 * what the chat draws the artifact's card from (apps/web rows/artifact-cards.tsx).
 */
export const endArtifactStep = (ctx: TurnToolCtx, s: WorkStep, id: string, output: string) =>
  Effect.map(ctx.finish(s, "ok", output), (done) =>
    ctx.keep({ tool: s.tool ?? s.kind, args: JSON.stringify({ artifact: id }), status: "ok", result: output, title: s.title, detail: s.detail, ...(done.durationMs != null && { ms: done.durationMs }) })
  )
/** A write is about to run (no failover after it). */
export const markWrite = (ctx: TurnToolCtx) => Effect.sync(() => ctx.onWrite())

/** A tool's answer: a refusal is one too, in the words the agent reads. */
export const answer = (tool: ToolEffect): Effect.Effect<ToolResult> => Effect.catchTag(tool, "ToolRefusal", (refused) => Effect.succeed(textResult(refused.message, true)))
