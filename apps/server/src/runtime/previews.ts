// Previews: shared by zorel_preview (an agent) and the chat's Run (the person).
import { Effect } from "effect"
import type { Chat } from "@zorel/contracts"
import { projectFor } from "#server/memory/chat"
import { freePort, outputTail, portsOf, previewFolder, previewKey, previewLine, waitForPort } from "#server/workspace/preview"
import { Procs } from "#server/workspace/procs"
import { sharedRun } from "#server/lib/scoped-run"
import { managerOf, scriptsOf } from "#server/workspace/terminals"
import type { RuntimeBase } from "./core"

export const makePreviews = Effect.fnUntraced(function* ({ store, workspace, procs, terminals, browsers }: Pick<RuntimeBase, "store" | "workspace" | "procs" | "terminals" | "browsers">) {
  const previews = new Map<string, { chatId: string; shellId: string; port: number }>() // chat + preview key → its running server
  // The conversation a chat's work came from: itself, or the one its task was given in, all the way up.
  const rootOf = Effect.fnUntraced(function* (chatId: string) {
    let id = chatId
    for (let up = yield* store.chat(id); up?.parentId; up = yield* store.chat(id)) id = up.parentId
    return id
  })
  // A team server's browser reaches a local port only when it is a preview of its own chat or of the same work (a task sees
  // what its asker runs, and the other way), and still held by what Zorel started: a port left free may be anyone's next.
  browsers.previewsBy(Effect.fnUntraced(function* (chatIds, port) {
    const on = [...previews.values()].filter((p) => p.port === port)
    if (!on.length || !chatIds.length) return false
    const roots = new Set(yield* Effect.forEach(chatIds, rootOf))
    for (const p of on) {
      const shell = terminals.get(p.shellId)
      if (shell && !shell.ended && roots.has(yield* rootOf(p.chatId)) && (yield* Effect.provideService(portsOf(shell.proc.pid), Procs, procs)).includes(port)) return true
    }
    return false
  }))
  // Where it runs, the line and a free port; a string is what's wrong.
  // agentId: an agent's call runs in its own worktree when it has one (spec 016); the person's Run, in the chat's folder.
  const planPreview = Effect.fnUntraced(function* (chat: Chat, args: { script?: unknown; command?: unknown; folder?: unknown }, agentId?: string | null) {
    const root = workspace.cwdOf(chat.id, projectFor(chat, chat.projectId ? (yield* store.project(chat.projectId)) : undefined, agentId))
    const where = previewFolder(root, args.folder)
    if (typeof where === "string") return where
    const port = yield* Effect.sync(freePort)
    const scripts = scriptsOf(where.dir)
    const built = previewLine(args, scripts, managerOf(where.dir), port)
    if (typeof built === "string") return built
    // runs: everything it runs, the script's own words too (what the policy reads).
    return { dir: where.dir, port, ...built, runs: [built.line, scripts.find((s) => s.name === built.label)?.command].filter(Boolean).join("\n"), key: `${chat.id}|${previewKey(chat.projectId ?? chat.id, root, where.dir, built.label)}` }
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
    previews.set(plan.key, { chatId: chat.id, shellId: shell.id, port: at })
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
