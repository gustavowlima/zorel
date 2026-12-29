// Files between a program and Zorel (spec 064). A file never travels as text a model types: the tool answers a one-use
// address, and the program sends or takes the bytes there itself, so a copy is exact. Markdown becomes a document and a
// CSV or Excel file becomes a sheet (its original kept with it); anything else is kept as the file it is. Sending again
// an artifact makes its next version, only if it is still at the version the program read.
import type { ArtifactMeta } from "@zorel/contracts/artifacts"
import { kindOfFile } from "@zorel/contracts/content-kind"
import { Effect } from "effect"
import { docExcerpt, sheetExcerpt } from "#server/artifacts/excerpt"
import { docVersion } from "#server/artifacts/kinds/board"
import { snapshotBytes } from "#server/artifacts/kinds/sheet"
import { artifactKindOf } from "#server/artifacts/lazy-index"
import type { ArtifactReaderShape, ArtifactWriterShape, Opened } from "#server/artifacts/service"
import { asWorkbook, sheetTitle } from "#server/artifacts/sheet-routes"
import { SheetError } from "@zorel/sheet-core"
import type { Repository } from "#server/db"
import type { Rooms } from "#server/live/rooms"
import { str, type ToolDef } from "#server/connectors/tools"
import { ToolRefusal } from "#server/turn-tools/tool-effects"
import { type ActiveProgram, programById, programOrigin, publicOrigin, randomToken, sha256 } from "./tokens"

const MB = 1024 * 1024
export const MAX_FILE = 50 * MB
const TICKET_MS = 10 * 60_000
export const FILES_PATH = "/mcp/files/"

export const FILE_TOOLS: ReadonlyArray<ToolDef> = [
  {
    name: "zorel_file_send",
    description:
      "Send a local file to Zorel as an artifact, byte for byte. Answers a one-use address and the curl command that sends the file there: run it; never paste or retype the file's content. Markdown (.md) becomes an editable document, .csv and .xlsx an editable sheet, .html a page; anything else stays a file. To send a new version of an artifact that exists, pass artifact and the version zorel_artifact_read gave.",
    inputSchema: {
      properties: {
        name: { type: "string", description: "The file's name with its extension: it decides what the artifact is." },
        title: { type: "string", description: "The new artifact's title (default: from the file's name)." },
        artifact: { type: "string", description: "The artifact this file is a new version of." },
        version: { type: "number", description: "With artifact: the version zorel_artifact_read gave." },
        separate: { type: "boolean", description: "Create another artifact even when one of yours already has this title." }
      },
      required: ["name"]
    }
  },
  {
    name: "zorel_file_get",
    description: "Download an artifact that is a file or a page (html, pdf, image, ...) exactly as it is. Answers a one-use address and the curl command. Documents, sheets and boards are read with their own tools.",
    inputSchema: { properties: { artifact: { type: "string" } }, required: ["artifact"] }
  }
]

const LIVE: ReadonlySet<string> = new Set(["document", "sheet", "board", "table"])
type Target = "document" | "sheet" | "file"
interface Send { readonly kind: "send"; readonly name: string; readonly title: string; readonly target: Target; readonly onto?: { readonly id: string; readonly version: number } }
interface Get { readonly kind: "get"; readonly artifact: string }
interface Ticket { readonly program: string; readonly until: number; readonly use: Send | Get }
export interface Sent { readonly artifact: string; readonly kind: string; readonly title: string; readonly version: number; readonly url: string }

const NOT_FOUND = "That artifact was not found, or you may not open it."
const VIEW_ONLY = "That artifact is view-only for you: you cannot change it."
const GONE = "This address was already used or has expired. Ask for another one."
const TROUBLE: Readonly<Record<string, string>> = { "artifact.not_found": NOT_FOUND, "artifact.view_only": VIEW_ONLY, "artifact.too_large": "The file is too large." }
const refuse = (message: string) => new ToolRefusal({ message })
/** Expected refusals in words; anything else is a fault, for the log. */
const said = <A, E extends { readonly _tag: string }>(work: Effect.Effect<A, E>) =>
  Effect.catch(work, (e) => {
    const words = TROUBLE[e._tag]
    return words ? Effect.fail(refuse(words)) : Effect.andThen(Effect.logWarning(`a program's file was not saved: ${String(e)}`), Effect.fail(refuse("Zorel could not save the file. Try again.")))
  })

const targetOf = (name: string): Target => {
  const { kind } = kindOfFile(name)
  return kind === "markdown" ? "document" : kind === "csv" || kind === "sheet" ? "sheet" : "file"
}
/** The whole body, or undefined past `max` (the rest is not read). */
const readUpTo = (body: ReadableStream<Uint8Array>, max: number) =>
  Effect.tryPromise({
    try: async () => {
      const parts: Uint8Array[] = []
      let size = 0
      for await (const part of body) {
        size += part.byteLength
        if (size > max) return undefined // leaving the loop cancels the stream
        parts.push(part)
      }
      return new Uint8Array(Buffer.concat(parts))
    },
    catch: () => refuse("The file did not arrive whole. Ask for another address and send it again.")
  })

export const makeFiles = (d: { readonly store: Repository; readonly reader: ArtifactReaderShape; readonly writer: ArtifactWriterShape; readonly rooms: Rooms }) => {
  const tickets = new Map<string, Ticket>() // by the hash of the address's token; a restart only means asking again
  const issue = (program: string, use: Ticket["use"]) => {
    const now = Date.now()
    for (const [key, t] of tickets) if (t.until <= now) tickets.delete(key)
    const token = randomToken()
    tickets.set(sha256(token), { program, until: now + TICKET_MS, use })
    return `${programOrigin()}${FILES_PATH}${token}`
  }
  /** The ticket, spent, and the program that asked for it, which must still be good. */
  const take = <K extends "send" | "get">(token: string, kind: K) =>
    Effect.gen(function* () {
      const key = sha256(token)
      const ticket = tickets.get(key)
      if (!ticket || ticket.use.kind !== kind || ticket.until <= Date.now()) return yield* refuse(GONE)
      tickets.delete(key)
      const program = yield* programById(d.store, ticket.program)
      if (!program || (kind === "send" && !program.row.write)) return yield* refuse("This program's access was revoked or has expired.")
      return { use: ticket.use as Extract<Ticket["use"], { kind: K }>, who: program.who }
    })

  const sentOf = (meta: Pick<ArtifactMeta, "id" | "kind" | "title">, version: number): Sent => ({ artifact: meta.id, kind: meta.kind, title: meta.title, version, url: `${publicOrigin()}/#/artifacts/${meta.id}` })

  /** What a live artifact's version is made of; a file that cannot be read says so before anything is written. */
  const converted = (use: Send, bytes: Uint8Array) =>
    Effect.try({
      try: () => {
        if (use.target === "document") {
          new TextDecoder("utf-8", { fatal: true }).decode(bytes)
          const snap = { bytes, contentType: "text/markdown" } // the file itself: a document's version is Markdown
          return { ...snap, excerpt: docExcerpt(snap) }
        }
        const snap = { bytes: snapshotBytes(asWorkbook(bytes, kindOfFile(use.name).kind === "csv" ? "csv" : "sheet", true)), contentType: "application/json" }
        return { ...snap, excerpt: sheetExcerpt(snap) }
      },
      catch: (e) => refuse(`${use.name} could not be read as a ${use.target}${e instanceof SheetError ? `: ${e.message}` : ""}.`)
    })
  type Converted = Effect.Success<ReturnType<typeof converted>>
  /** The version, the live state from it, and a sheet's original file beside it (a search finds it; it goes with the sheet). */
  const writeLive = (who: ActiveProgram["who"], id: string, use: Send, made: Converted, original: Uint8Array) =>
    Effect.gen(function* () {
      const version = yield* said(d.writer.writeVersion(who, id, { ...made, author: { type: "person", id: who.id } }))
      yield* said(d.rooms.restore(who, id, made.bytes))
      if (use.target === "sheet") yield* said(d.writer.upload(who, { name: use.name, contentType: kindOfFile(use.name).rule.mime, body: original, parentId: id }))
      return version.n
    })

  const create = (who: ActiveProgram["who"], use: Send, bytes: Uint8Array) =>
    Effect.gen(function* () {
      if (use.target === "file") {
        const meta = yield* said(d.writer.upload(who, { name: use.name, title: use.title, contentType: kindOfFile(use.name).rule.mime, body: bytes }))
        return sentOf(meta, meta.currentVersion)
      }
      const made = yield* converted(use, bytes)
      const meta = yield* said(d.writer.create(who, { kind: use.target, title: use.title }))
      const version = yield* writeLive(who, meta.id, use, made, bytes).pipe(Effect.onError(() => Effect.ignore(d.writer.remove(who, meta.id)))) // no empty artifact left behind
      return sentOf(meta, version)
    })
  const renew = (who: ActiveProgram["who"], use: Send, onto: NonNullable<Send["onto"]>, bytes: Uint8Array) =>
    Effect.gen(function* () {
      const meta = yield* said(d.reader.get(who, onto.id))
      if (use.target === "file") {
        yield* unchanged(meta.currentVersion, onto.version)
        const version = yield* said(d.writer.writeVersion(who, meta.id, { bytes, contentType: kindOfFile(use.name).rule.mime, author: { type: "person", id: who.id } }))
        return sentOf(meta, version.n)
      }
      const made = yield* converted(use, bytes)
      yield* said(d.rooms.save(meta.id)) // what someone typed a moment ago is a version of its own before this one
      yield* Effect.flatMap(liveVersion(who, meta.id), (now) => unchanged(now, onto.version))
      return sentOf(meta, yield* writeLive(who, meta.id, use, made, bytes))
    })
  const unchanged = (now: number, read: number) =>
    now === read ? Effect.void : Effect.fail(refuse(`The artifact changed since you read it (version ${now}, you read ${read}). Nothing was written: read it again, then ask for another address.`))
  const liveVersion = (who: ActiveProgram["who"], id: string) =>
    said(Effect.acquireUseRelease(d.rooms.reader(who, id), ({ doc }) => Effect.sync(() => docVersion(doc)), ({ release }) => release))

  return {
    /** zorel_file_send: checks what it can before the file travels, then the address. */
    askSend: (p: ActiveProgram, args: Record<string, unknown>) =>
      Effect.gen(function* () {
        const name = str(args.name, 200).replace(/^.*[/\\]/, "").trim()
        if (!name) return yield* refuse("name is required: the file's name with its extension.")
        const target = targetOf(name)
        const title = str(args.title, 200).trim() || (target === "file" ? name : sheetTitle(name))
        const id = str(args.artifact, 100)
        if (!id) {
          const kind = target === "file" ? artifactKindOf(name) : target
          const twin = (yield* d.reader.list(p.who, { q: title, kind, owner: p.who.id })).find((m) => m.title === title)
          if (twin && args.separate !== true) return yield* refuse(`You already have "${title}" (${twin.id}). To update it, read it with zorel_artifact_read and pass artifact and version; for another one, pass separate: true or a different title.`)
          return issue(p.row.id, { kind: "send", name, title, target })
        }
        const meta = yield* said(d.reader.get(p.who, id))
        if (meta.access !== "edit" || meta.source !== "own") return yield* refuse(VIEW_ONLY)
        if (meta.kind !== (target === "file" ? artifactKindOf(name) : target)) return yield* refuse(`"${meta.title}" is a ${meta.kind}, and ${name} would be a ${target}. Send it as a new artifact, or send a file of the same kind.`)
        if (typeof args.version !== "number") return yield* refuse("version is required with artifact: the one zorel_artifact_read gave.")
        return issue(p.row.id, { kind: "send", name, title: meta.title, target, onto: { id, version: args.version } })
      }),
    askGet: (p: ActiveProgram, args: Record<string, unknown>) =>
      Effect.gen(function* () {
        const meta = yield* said(d.reader.get(p.who, str(args.artifact, 100)))
        if (meta.source === "own" && LIVE.has(meta.kind)) return yield* refuse(`"${meta.title}" is a ${meta.kind}: read it with its own tool.`)
        return { url: issue(p.row.id, { kind: "get", artifact: meta.id }), name: meta.title }
      }),
    receive: (token: string, body: ReadableStream<Uint8Array> | null): Effect.Effect<Sent, ToolRefusal> =>
      Effect.gen(function* () {
        const { use, who } = yield* take(token, "send")
        const max = use.target === "file" ? MAX_FILE : kindOfFile(use.name).rule.maxBytes // what becomes live is capped as the viewers cap it
        const bytes = body ? yield* readUpTo(body, max) : new Uint8Array()
        if (!bytes) return yield* refuse(`${use.name} is too large: at most ${max / MB} MB.`)
        if (bytes.byteLength === 0) return yield* refuse(`${use.name} arrived empty.`)
        return yield* use.onto ? renew(who, use, use.onto, bytes) : create(who, use, bytes)
      }),
    give: (token: string): Effect.Effect<Opened, ToolRefusal> => Effect.flatMap(take(token, "get"), ({ use, who }) => said(d.reader.open(who, use.artifact)))
  }
}
export type ProgramFiles = ReturnType<typeof makeFiles>
