// Zorel's own MCP server (spec 064): POST /mcp with a program's token. It gives the artifact tools the agents have, as the
// person who made the token: list, read, create, edit, send and take files. Nothing here deletes an artifact, changes who
// sees it, runs a command or answers an approval, and a write always names the version it read.
import { Effect } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { Peer } from "#server/access/access"
import type { ArtifactReaderShape, ArtifactWriterShape } from "#server/artifacts/service"
import type { Repository } from "#server/db"
import { claimLimit } from "#server/devices/devices"
import { agentTools } from "#server/live/agent-tools"
import type { Rooms } from "#server/live/rooms"
import { answerMcp, str, textResult, type ToolDef } from "#server/connectors/tools"
import { ARTIFACT_TOOLS, artifacts } from "#server/turn-tools/artifacts"
import { BOARD_TOOLS, boards, type RefsPort } from "#server/turn-tools/boards"
import type { ToolResult, TurnToolCtx, TurnToolModule } from "#server/turn-tools/context"
import { DOC_TOOLS, docs } from "#server/turn-tools/docs"
import { SHEET_TOOLS, sheets } from "#server/turn-tools/sheets"
import { TABLE_TOOLS, tables } from "#server/turn-tools/tables"
import { answer, type ToolEffect, ToolRefusal } from "#server/turn-tools/tool-effects"
import { FILE_TOOLS, FILES_PATH, makeFiles } from "./files"
import { type ActiveProgram, programOf } from "./tokens"

const CREATE: ToolDef = {
  name: "zorel_artifact_create",
  description: "Create an empty document, sheet or board, then fill it with that kind's edit tool. To turn a file into one, use zorel_file_send. A table lives only inside a document: pass document, then show it there with zorel_doc_edit's data_table. Returns its id.",
  inputSchema: { properties: { kind: { type: "string", enum: ["document", "sheet", "board", "table"] }, title: { type: "string" }, document: { type: "string", description: "Only for a table: the document it belongs to." } }, required: ["kind", "title"] }
}
/** The tools that only look; every other one needs a token that may edit. */
const READS = new Set(["zorel_artifact_list", "zorel_artifact_read", "zorel_doc_read", "zorel_sheet_read", "zorel_board_read", "zorel_board_look", "zorel_table_read", "zorel_file_get"])
const VERSION = { type: "number", description: "The version the read tool gave you. If the artifact changed since, nothing is written and you get its current state." }

const FAMILIES: ReadonlyArray<{ readonly defs: ReadonlyArray<ToolDef>; readonly module: TurnToolModule }> = [
  { defs: ARTIFACT_TOOLS.filter((t) => READS.has(t.name)), module: artifacts }, // sharing stays in Zorel; creating is ours
  { defs: DOC_TOOLS, module: docs },
  { defs: SHEET_TOOLS, module: sheets },
  { defs: BOARD_TOOLS, module: boards },
  { defs: TABLE_TOOLS, module: tables }
]
/** An edit of what exists must say the version it read: the person may be working on it too. */
const strict = (t: ToolDef): ToolDef => {
  const s = t.inputSchema as { readonly properties?: Record<string, unknown>; readonly required?: ReadonlyArray<string> }
  if (READS.has(t.name)) return t
  return { ...t, inputSchema: { ...s, properties: { ...s.properties, version: VERSION }, required: [...new Set([...(s.required ?? []), "version"])] } }
}
const TOOLS: ReadonlyArray<ToolDef> = [...FAMILIES.flatMap((f) => f.defs.map(strict)), CREATE, ...FILE_TOOLS].map(({ name, description, inputSchema }) => ({ name, description, inputSchema, annotations: { readOnlyHint: READS.has(name), destructiveHint: false, openWorldHint: false } }))
const FAMILY = new Map(FAMILIES.flatMap((f) => f.defs.map((t) => [t.name, f.module] as const)))

export const programRoutes = (d: { readonly store: Repository; readonly reader: ArtifactReaderShape; readonly writer: ArtifactWriterShape; readonly rooms: Rooms; readonly refs: RefsPort }) => {
  const files = makeFiles(d)
  const { finishTurn, ...ports } = agentTools(d.rooms, { reader: d.reader, writer: d.writer, refs: d.refs })

  // One call is its own small turn: no chat and no agent, so the tools act as the person, and nothing of it is kept in a chat.
  const contextOf = (p: ActiveProgram) => {
    const step = { title: "", kind: "", status: "running" }
    return { ports, row: { id: crypto.randomUUID() }, agent: undefined, person: p.who.id, role: p.who.role, step: () => Effect.succeed(step), finish: () => Effect.succeed(step), keep: () => {}, onWrite: () => {} } as unknown as TurnToolCtx
  }

  const create = (p: ActiveProgram, args: Record<string, unknown>): ToolEffect =>
    Effect.gen(function* () {
      const kind = CREATABLE.find((k) => k === args.kind)
      const [title, document] = [str(args.title, 200).trim(), str(args.document, 100)]
      if (!kind || !title) return yield* new ToolRefusal({ message: "kind must be document, sheet, board or table, and title is required." })
      if ((kind === "table") !== (document !== "")) return yield* new ToolRefusal({ message: "A table needs document (the document it belongs to); the other kinds take none." })
      const made = yield* d.writer.create(p.who, { kind, title, ...(document && { parentId: document }) }).pipe(Effect.mapError(() => new ToolRefusal({ message: "That document was not found, or you may not edit it." })))
      return textResult(`Created ${made.kind} "${made.title}" with id ${made.id}. Read it, then fill it with its edit tool.`)
    })

  const run = (p: ActiveProgram, name: string, args: Record<string, unknown>): ToolEffect => {
    if (name === CREATE.name) return create(p, args)
    if (name === "zorel_file_send") return Effect.map(files.askSend(p, args), (url) => textResult(`Send the file from the person's computer, with its path in place of FILE:\ncurl -sS -T "FILE" "${url}"\nThe address works once, for 10 minutes. The answer has the artifact's id, version and link.`))
    if (name === "zorel_file_get") return Effect.map(files.askGet(p, args), (got) => textResult(`Download "${got.name}", with where to save it in place of FILE:\ncurl -sS -f -o "FILE" "${got.url}"\nThe address works once, for 10 minutes.`))
    const module = FAMILY.get(name)
    if (!module) return Effect.fail(new ToolRefusal({ message: `Tool not available: ${name}` }))
    if (!READS.has(name) && typeof args.version !== "number") return Effect.fail(new ToolRefusal({ message: "version is required: read the artifact first and pass the version you got." }))
    const ctx = contextOf(p)
    return module.handle(ctx, name, args).pipe(Effect.ensuring(finishTurn(ctx.row.id)))
  }

  const refusals = claimLimit(30) // a minute from one address: a good token is never counted
  const services = Effect.context<never>()
  const mcp = HttpRouter.add("POST", "/mcp", Effect.gen(function* () {
    const req = yield* HttpServerRequest.HttpServerRequest
    const program = yield* programOf(d.store, req.headers.authorization)
    if (!program) {
      if (!refusals((yield* Peer)(req))) return HttpServerResponse.jsonUnsafe({ error: "too_many" }, { status: 429 })
      return HttpServerResponse.jsonUnsafe({ error: "invalid_token" }, { status: 401, headers: { "www-authenticate": "Bearer" } })
    }
    const runPromise = Effect.runPromiseWith(yield* services) // the SDK waits for promises
    const session = {
      tools: program.row.write ? TOOLS : TOOLS.filter((t) => READS.has(t.name)),
      call: (name: string, args: Record<string, unknown>): Promise<ToolResult> =>
        runPromise(answer(run(program, name, args)).pipe(Effect.catchCause((cause) => Effect.as(Effect.logError(`program tool ${name} failed`, cause), textResult("Zorel failed to do that. Try again.", true)))))
    }
    return HttpServerResponse.fromWeb(yield* answerMcp(session, req.source as Request))
  }).pipe(Effect.orDie))

  const token = Effect.map(HttpServerRequest.HttpServerRequest, (req) => new URL(req.url, "http://x").pathname.slice(FILES_PATH.length))
  const refused = (e: ToolRefusal) => HttpServerResponse.jsonUnsafe({ error: e.message }, { status: 400 })
  const postOnly = Effect.succeed(HttpServerResponse.empty({ status: 405, headers: { allow: "POST" } }))
  return [
    mcp,
    // No stream and no session to end: a client that asks is told so, as the protocol says.
    HttpRouter.add("GET", "/mcp", postOnly),
    HttpRouter.add("DELETE", "/mcp", postOnly),
    HttpRouter.add("PUT", `${FILES_PATH}:token`, Effect.gen(function* () {
      const req = yield* HttpServerRequest.HttpServerRequest
      return yield* files.receive(yield* token, (req.source as Request).body).pipe(Effect.match({ onSuccess: (sent) => HttpServerResponse.jsonUnsafe(sent, { status: 201 }), onFailure: refused }))
    }).pipe(Effect.orDie)),
    HttpRouter.add("GET", `${FILES_PATH}:token`, Effect.gen(function* () {
      const file = yield* files.give(yield* token)
      const body = yield* Effect.mapError(file.body(), () => new ToolRefusal({ message: "The file could not be read." }))
      return HttpServerResponse.fromWeb(new Response(body, { headers: { "content-type": "application/octet-stream", "content-disposition": "attachment", "x-content-type-options": "nosniff", "cache-control": "no-store", "content-length": String(file.size) } }))
    }).pipe(Effect.catchTag("ToolRefusal", (e) => Effect.succeed(refused(e))), Effect.orDie))
  ] as const
}
const CREATABLE = ["document", "sheet", "board", "table"] as const
