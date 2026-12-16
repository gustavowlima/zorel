// Previews: shared by zorel_preview (an agent) and the chat's Run (the person).
import { Effect } from "effect"
import type { Chat } from "@zorel/contracts"
import { projectFor } from "../chat.ts"
import { freePort, outputTail, previewFolder, previewKey, previewLine, waitForPort } from "../preview.ts"
import { Procs } from "../procs.ts"
import { sharedRun } from "../scoped-run.ts"
import { managerOf, scriptsOf } from "../terminals.ts"
import type { RuntimeBase } from "./core.ts"

export const makePreviews = Effect.fnUntraced(function* ({ store, workspace, procs, terminals }: Pick<RuntimeBase, "store" | "workspace" | "procs" | "terminals">) {
  const previews = new Map<string, { shellId: string; port: number }>() // chat + preview key → its running server
  // Where it runs, the line and a free port; a string is what's wrong.
  // agentId: an agent's call runs in its own worktree when it has one (spec 016); the person's Run, in the chat's folder.
  const planPreview = Effect.fnUntraced(function* (chat: Chat, args: { script?: unknown; command?: unknown; folder?: unknown }, agentId?: string | null) {
    const root = workspace.cwdOf(chat.id, projectFor(chat, chat.projectId ? (yield* store.project(chat.projectId)) : undefined, agentId))
    const where = previewFolder(root, args.folder)
    if (typeof where === "string") return where
    const port = yield* Effect.sync(freePort)
    const built = previewLine(args, scriptsOf(where.dir), managerOf(where.dir), port)
    if (typeof built === "string") return built
    return { dir: where.dir, port, ...built, key: `${chat.id}|${previewKey(chat.projectId ?? chat.id, root, where.dir, built.label)}` }
  })
  type PreviewPlan = Exclude<Effect.Success<ReturnType<typeof planPreview>>, string>
  // The port of the same server still running in this chat (reused, not started twice).
  const runningPreview = (plan: PreviewPlan) => {
    const known = previews.get(plan.key)
    return known && terminals.get(known.shellId)?.ended === false ? known.port : undefined
  }
  // Starts it in a shell of the chat (the Terminal panel shows it) and waits until it listens.
  const launch = Effect.fn("preview.launch")(function* (chat: Pick<Chat, "id">, plan: PreviewPlan): Effect.fn.Return<{ port: number } | { error: string; tail: string }> {
    const shell = terminals.open({ chatId: chat.id, cwd: plan.dir, cols: 120, rows: 30, run: { name: plan.label, line: `${plan.line}\r` }, env: { PORT: String(plan.port) } })
    if (!shell) return { error: "Too many terminals are open", tail: "" }
    const at = yield* Effect.provideService(waitForPort(shell.proc.pid, plan.port, () => shell.ended), Procs, procs)
    if (at === undefined) return { error: "The server didn't start listening", tail: outputTail(shell.output.read()) }
    previews.set(plan.key, { shellId: shell.id, port: at })
    return { port: at }
  })
  // Asked again while it starts (Run pressed twice, or left and pressed again), it's the same server.
  const asked = new Map<string, Effect.Effect<Effect.Success<ReturnType<typeof launch>>>>()
  const started = yield* sharedRun((key: string) => asked.get(key)!)
  const launchPreview = (chat: Pick<Chat, "id">, plan: PreviewPlan) => Effect.suspend(() => {
    asked.set(plan.key, launch(chat, plan))
    return started(plan.key)
  })
  return { planPreview, runningPreview, launchPreview }
})
export type Previews = Effect.Success<ReturnType<typeof makePreviews>>
