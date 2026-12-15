// What the artifact tool families (docs, sheets, boards, artifacts) share: a refusal in words and the Effect side of the
// turn's Promise-based context. The handlers are Effects; `runTool` is the one place that turns one back into the
// Promise `TurnToolHandler` (turn-tools/context.ts) answers with.
import type { WorkStep } from "@zorel/contracts/events"
import { Data, Effect } from "effect"
import { textResult } from "../tools.ts"
import type { ToolResult, TurnToolCtx } from "./context.ts"

/** The reason in words an agent reads when a tool cannot do what it asked (not found, view-only, a stale version, a bad argument). */
export class ToolRefusal extends Data.TaggedError("ToolRefusal")<{ readonly message: string }> {}

/** A tool handler: answers with a result, or refuses in words (which becomes an error result). */
export type ToolEffect = Effect.Effect<ToolResult, ToolRefusal>

/** The turn's step and finish, as Effects (the turn context keeps its Promise shape for every tool family). */
export const startStep = (ctx: TurnToolCtx, title: string, tool: string, detail?: string) => Effect.promise(() => ctx.step(title, tool, detail))
export const endStep = (ctx: TurnToolCtx, s: WorkStep, status: WorkStep["status"], output?: string) => Effect.promise(() => ctx.finish(s, status, output))
/**
 * A write to an artifact went through: its step ends and is kept on the reply, with the artifact's id as its args. That is
 * what the chat draws the artifact's card from (apps/web rows/artifact-cards.tsx).
 */
export const endArtifactStep = (ctx: TurnToolCtx, s: WorkStep, id: string, output: string) =>
  Effect.map(endStep(ctx, s, "ok", output), (done) =>
    ctx.keep({ tool: s.tool ?? s.kind, args: JSON.stringify({ artifact: id }), status: "ok", result: output, title: s.title, detail: s.detail, ...(done.durationMs != null && { ms: done.durationMs }) })
  )
/** A write is about to run (no failover after it). */
export const markWrite = (ctx: TurnToolCtx) => Effect.sync(() => ctx.onWrite())

/** The edge: a refusal is an error result, anything else is a defect and rejects like an unhandled handler would. */
export const runTool = (tool: ToolEffect): Promise<ToolResult> =>
  Effect.runPromise(Effect.catchTag(tool, "ToolRefusal", (refused) => Effect.succeed(textResult(refused.message, true))))
