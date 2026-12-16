import { PreviewFailed } from "@zorel/contracts"
import { Effect } from "effect"
import { HttpApiError } from "effect/http-api"
import { existsSync } from "node:fs"
import { join } from "node:path"
import { DataDir, projectFor } from "../chat.ts"
import { Store } from "../db.ts"
import { Runtime } from "../runtime.ts"
import { notFound } from "../route-helpers.ts"
import { Workspace } from "../workspace.ts"
import { createFile, FsError, inside, moveInto, osCommand, readText, renamePath, restore, trash, writeText } from "../fs-ops.ts"
import { findIn, findPattern, globsOf } from "../find.ts"
import { Procs } from "../procs.ts"
import { scriptsOf, serversUnder, Terminals } from "../terminals.ts"
import { chatHandlers, chatRoot, ownedBy } from "./shared.ts"

// The chat's folder at work: its shells, runs, scripts, servers, preview and the Files panel.
export const ChatFiles = Effect.gen(function* () {
  const store = yield* Store
  const dataDir = yield* DataDir
  const workspace = yield* Workspace
  const runtime = yield* Runtime
  const procs = yield* Procs
  const terminals = yield* Terminals
  // The servers of a chat's folder (terminals.ts), placed also by the chat's own shells and agent sessions.
  const chatServers = (chatId: string, root: string) =>
    serversUnder(ownedBy(runtime, terminals, new Map([[chatId, root]]))).pipe(Effect.provideService(Procs, procs), Effect.map((list) => list.map(({ root: _root, ...s }) => s)))
  return chatHandlers({
    terminals: ({ params }) => Effect.flatMap(store.chat(params.id), (chat) => (chat ? Effect.map(procs.list, (table) => terminals.of(chat.id, table)) : notFound())),
    runs: ({ params }) => Effect.flatMap(store.chat(params.id), (chat) => (chat ? store.runsOf(chat.id) : notFound())),
    closeTerminal: ({ params }) =>
      Effect.sync(() => {
        if (terminals.get(params.terminal)?.chatId === params.id) terminals.close(params.terminal)
      })
    ,
    scripts: ({ params }) => Effect.map(chatRoot(params.id), scriptsOf),
    preview: ({ params, payload }) =>
      runtime.preview(params.id, payload).pipe(
        Effect.mapError(() => new HttpApiError.NotFound()),
        Effect.flatMap((r) => ("error" in r ? Effect.fail(new PreviewFailed({ message: r.error })) : Effect.succeed(r)))
      )
    ,
    servers: ({ params }) => Effect.flatMap(chatRoot(params.id), (root) => chatServers(params.id, root)),
    // Stops a server of that list (SIGTERM); a pid outside it is not found.
    stopServer: ({ params }) =>
      Effect.flatMap(chatRoot(params.id), (root) =>
        Effect.flatMap(chatServers(params.id, root), (list) => (list.some((s) => s.pid === params.pid) ? Effect.sync(() => void process.kill(params.pid, "SIGTERM")) : notFound()))
      )
    ,
    // A path printed in the terminal, opened in the computer's default app; only files inside the chat's folder.
    openFile: ({ params, payload }) =>
      Effect.gen(function* () {
        const chat = yield* store.chat(params.id)
        if (!chat) return yield* notFound()
        const root = yield* chatRoot(chat.id)
        const file = yield* Effect.try(() => inside(root, payload.path)).pipe(Effect.mapError(() => new HttpApiError.BadRequest()))
        if (!existsSync(file)) return yield* new HttpApiError.BadRequest()
        yield* Effect.sync(() => Bun.spawn(osCommand("open", file), { stdout: "ignore", stderr: "ignore", windowsHide: true } as never))
      })
    ,
    readFile: ({ params, query }) =>
      Effect.gen(function* () {
        const root = yield* chatRoot(params.id)
        return yield* Effect.try(() => readText(root, query.path)).pipe(Effect.mapError(() => new HttpApiError.BadRequest()))
      })
    ,
    // Find in files: the files the tree lists (the chat's folder, .gitignore respected), searched as text.
    findInFiles: ({ params, query }) =>
      Effect.gen(function* () {
        const chat = yield* store.chat(params.id)
        if (!chat) return yield* notFound()
        const project = projectFor(chat, chat.projectId ? yield* store.project(chat.projectId) : undefined)
        const pattern = yield* Effect.try(() => findPattern({ text: query.text, caseSensitive: !!query.caseSensitive, wholeWord: !!query.wholeWord, regex: !!query.regex })).pipe(
          Effect.mapError(() => new HttpApiError.BadRequest())
        )
        const listed = project ? yield* workspace.files(project, null) : []
        const root = workspace.cwdOf(chat.id, project)
        const paths = listed.filter((f) => f.status !== "deleted").map((f) => f.path)
        // Interrupted (the client cancelled or went away): the signal stops the walk at the next file.
        return yield* Effect.promise((signal) => findIn(root, paths, pattern, globsOf(query.include), globsOf(query.exclude), signal))
      })
    ,
    // The Files panel's editor: saves a file it opened (inside the chat's folder, text, within the view limit).
    writeFile: ({ params, payload }) =>
      Effect.gen(function* () {
        const root = yield* chatRoot(params.id)
        return yield* Effect.try(() => writeText(root, payload.path, payload.contents)).pipe(
          Effect.tapError((e) => Effect.logWarning("file save failed", String(e))),
          Effect.mapError(() => new HttpApiError.BadRequest())
        )
      })
    ,
    // The Files panel (fs-ops.ts): each op checks its paths stay inside the chat's folder.
    fs: ({ params, payload: p }) =>
      Effect.gen(function* () {
        const chat = yield* store.chat(params.id)
        if (!chat) return yield* notFound()
        const root = yield* chatRoot(chat.id)
        const trashDir = join(dataDir, "trash")
        return yield* Effect.try(() => {
          const need = <T>(v: T | undefined): T => {
            if (v === undefined || v === "") throw new FsError("missing")
            return v
          }
          if (p.op === "create") createFile(root, need(p.path))
          else if (p.op === "rename") renamePath(root, need(p.path), need(p.to))
          else if (p.op === "move") moveInto(root, need(p.paths), p.to ?? "")
          else if (p.op === "delete") return { trashId: trash(root, need(p.paths), trashDir) }
          else if (p.op === "restore") restore(root, need(p.id), trashDir)
          else Bun.spawn(osCommand(p.op, inside(root, need(p.path))), { stdout: "ignore", stderr: "ignore", windowsHide: true } as never)
          return { trashId: null }
        }).pipe(Effect.tapError((e) => Effect.logWarning("files op failed", p.op, String(e))), Effect.mapError(() => new HttpApiError.BadRequest()))
      })
    ,
  })
})
