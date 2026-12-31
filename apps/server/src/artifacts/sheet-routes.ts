// Sheets from files (spec 044 + 043): a csv or xlsx artifact read as rows for the viewers, and "open as a sheet", which
// makes a new live sheet from it. Both start from `ArtifactReader.open`, so access is the service's (not allowed = 404).
import type { ArtifactMeta } from "@zorel/contracts/artifacts"
import { kindOfFile } from "@zorel/contracts/content-kind"
import type { SheetPreview } from "@zorel/contracts/files"
import { Effect, Schema } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import type { Rooms } from "../live/rooms"
import { bytesOf } from "./blob-store/blob-store"
import { csvSeparator, readSheet } from "#server/workspace/sheet-read"
import { sheetExcerpt } from "./excerpt"
import { importedWorkbook, previewOfSnapshot, snapshotBytes } from "./kinds/sheet"
import type { GoogleCalendar } from "#server/agenda/google"
import { exportCsv, exportXlsx, importXlsx, TOO_BIG } from "./sheet-files"
import { readWorkbook } from "@zorel/sheet-core/yjs"
import { LIMITS, SheetError, type Workbook } from "@zorel/sheet-core"
import { personOf } from "./person"
import type { ArtifactReaderShape, ArtifactWriterShape, Opened, Principal } from "./service"

const idOnly = Schema.Struct({ id: Schema.String })
const notFound = () => HttpServerResponse.empty({ status: 404 })

/** The sheet kind of a file by its name and type, or undefined when it is not a csv or an xlsx. */
const sheetKind = (name: string, contentType: string) => {
  const { kind } = kindOfFile(name, contentType)
  return kind === "csv" || kind === "sheet" ? kind : undefined
}

type SheetFileKind = NonNullable<ReturnType<typeof sheetKind>>
/** For the viewers: the rows as text, capped. */
const asRows = (bytes: Uint8Array, kind: SheetFileKind): SheetPreview => readSheet(bytes, kind)
/** For a new live sheet: an xlsx with its formulas and number formats. Cut at the sheet's limits, or refused past them (`whole`). */
export const asWorkbook = (bytes: Uint8Array, kind: SheetFileKind, whole = false): Workbook => {
  if (kind !== "csv") return importXlsx(bytes, whole)
  const rows = readSheet(bytes, kind, LIMITS)
  if (whole && rows.tabs.some((t) => t.truncatedRows || t.truncatedCols)) throw new SheetError(TOO_BIG)
  return importedWorkbook(rows, csvSeparator(bytes) === ";")
}

/** Reads artifact `id` (current version, or `v`) with `file` (a saved sheet of ours with `saved`): undefined = not found, "unsupported" = not a sheet, "unreadable". */
const readAs = <A>(reader: ArtifactReaderShape, who: Principal, id: string, v: number | undefined, file: (bytes: Uint8Array, kind: SheetFileKind) => A, saved: (rows: SheetPreview) => A) =>
  Effect.gen(function* () {
    const opened = yield* reader.open(who, id, v).pipe(Effect.option)
    return opened._tag === "None" ? undefined : yield* readOpened(opened.value, file, saved)
  })

const readOpened = <A>(opened: Opened, file: (bytes: Uint8Array, kind: SheetFileKind) => A, saved: (rows: SheetPreview) => A) =>
  Effect.gen(function* () {
    const kind = sheetKind(opened.name, opened.contentType)
    // A live sheet's saved versions are our own JSON: the same viewer reads them through their cached values.
    if (!kind && opened.contentType !== "application/json") return "unsupported" as const
    const blob = yield* opened.body().pipe(Effect.option)
    if (blob._tag === "None") return undefined
    const bytes = yield* bytesOf(blob.value)
    if (!kind) {
      const rows = previewOfSnapshot(bytes)
      return rows ? { sheet: saved(rows), name: opened.name } : ("unsupported" as const)
    }
    return yield* Effect.try(() => ({ sheet: file(bytes, kind), name: opened.name }))
  }).pipe(
    Effect.tapError((error) => Effect.logWarning(`artifact sheet read failed: ${String(error)}`)),
    Effect.orElseSucceed(() => "unreadable" as const)
  )

export const sheetTitle = (name: string) => name.replace(/\.[^./\\]+$/, "").trim() || "Sheet"

/** The rows of opened bytes, for the viewers. Shared by the member route and the public link route. */
export const sendSheet = (opened: Opened) =>
  Effect.gen(function* () {
    const got = yield* readOpened(opened, asRows, (rows) => rows)
    if (got === undefined) return notFound()
    if (got === "unsupported") return HttpServerResponse.empty({ status: 415 })
    if (got === "unreadable") return HttpServerResponse.empty({ status: 422 })
    return yield* HttpServerResponse.json(got.sheet satisfies SheetPreview)
  })

export const artifactSheetRead = (reader: ArtifactReaderShape) =>
  HttpRouter.add(
    "GET",
    "/api/artifacts/:id/sheet",
    Effect.gen(function* () {
      const { id } = yield* HttpRouter.schemaPathParams(idOnly)
      const v = new URL((yield* HttpServerRequest.HttpServerRequest).url, "http://x").searchParams.get("v")
      const opened = yield* Effect.flatMap(personOf, (who) => reader.open(who, id, v === null ? undefined : Number(v))).pipe(Effect.option)
      return opened._tag === "None" ? notFound() : yield* sendSheet(opened.value)
    }).pipe(Effect.orDie)
  )

/** POST: a new sheet artifact made from this csv/xlsx; answers it (201). The source stays as it is. */
export const artifactAsSheet = (reader: ArtifactReaderShape, writer: ArtifactWriterShape, rooms: Rooms) =>
  HttpRouter.add(
    "POST",
    "/api/artifacts/:id/as-sheet",
    Effect.gen(function* () {
      const { id } = yield* HttpRouter.schemaPathParams(idOnly)
      const who = yield* personOf
      const got = yield* readAs(reader, who, id, undefined, asWorkbook, importedWorkbook)
      if (got === undefined) return notFound()
      if (got === "unsupported") return HttpServerResponse.empty({ status: 415 })
      if (got === "unreadable") return HttpServerResponse.empty({ status: 422 })
      const source: ArtifactMeta = yield* reader.get(who, id)
      const made = yield* Effect.gen(function* () {
        const meta = yield* writer.create(who, { kind: "sheet", title: sheetTitle(got.name), ...(source.chatId && { chatId: source.chatId }), ...(source.projectId && { projectId: source.projectId }) })
        const bytes = snapshotBytes(got.sheet)
        yield* writer.writeVersion(who, meta.id, { bytes, contentType: "application/json", author: { type: "person", id: who.id }, excerpt: sheetExcerpt({ bytes, contentType: "application/json" }) })
        yield* rooms.restore(who, meta.id, bytes) // the live state starts from the file, not from an empty sheet
        return yield* reader.get(who, meta.id)
      }).pipe(Effect.option)
      return made._tag === "None" ? notFound() : HttpServerResponse.jsonUnsafe(made.value, { status: 201 })
    }).pipe(Effect.orDie)
  )

/** The live sheet's workbook, what its editors see now. */
const liveWorkbook = (rooms: Rooms, who: Principal, id: string) => Effect.acquireUseRelease(rooms.reader(who, id), ({ doc }) => Effect.sync(() => readWorkbook(doc)), ({ release }) => release)
const langOf = (query: URLSearchParams) => (query.get("lang") === "pt-BR" ? "pt-BR" : "en")

const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

/** GET: the live sheet as a file, what its editors see now: `format=xlsx` (every tab) or `format=csv` (`tab`, the first when absent). `lang` picks how money and dates show. */
export const artifactSheetExport = (reader: ArtifactReaderShape, rooms: Rooms) =>
  HttpRouter.add(
    "GET",
    "/api/artifacts/:id/export",
    Effect.gen(function* () {
      const { id } = yield* HttpRouter.schemaPathParams(idOnly)
      const query = new URL((yield* HttpServerRequest.HttpServerRequest).url, "http://x").searchParams
      const who = yield* personOf
      const meta = yield* reader.get(who, id).pipe(Effect.option)
      if (meta._tag === "None") return notFound()
      const format = query.get("format")
      if (meta.value.kind !== "sheet" || (format !== "csv" && format !== "xlsx")) return HttpServerResponse.empty({ status: 415 })
      const wb = yield* liveWorkbook(rooms, who, id)
      return format === "csv"
        ? HttpServerResponse.text(exportCsv(wb, query.get("tab") ?? undefined), { contentType: "text/csv; charset=utf-8" })
        : HttpServerResponse.uint8Array(yield* Effect.promise(() => exportXlsx(wb, langOf(query))), { contentType: XLSX_TYPE })
    }).pipe(Effect.orDie)
  )

/** POST: a copy of the live sheet as a Google Sheets file in the caller's own Drive (201, its address). 409 = they have to allow it first. */
export const artifactGoogleSheet = (reader: ArtifactReaderShape, rooms: Rooms, google: Pick<typeof GoogleCalendar.Service, "hasDrive" | "createSheet">) =>
  HttpRouter.add(
    "POST",
    "/api/artifacts/:id/google-sheet",
    Effect.gen(function* () {
      const { id } = yield* HttpRouter.schemaPathParams(idOnly)
      const query = new URL((yield* HttpServerRequest.HttpServerRequest).url, "http://x").searchParams
      const who = yield* personOf
      const meta = yield* reader.get(who, id).pipe(Effect.option)
      if (meta._tag === "None") return notFound()
      if (meta.value.kind !== "sheet") return HttpServerResponse.empty({ status: 415 })
      if (!google.hasDrive(who.id)) return HttpServerResponse.jsonUnsafe({ reason: "connect" }, { status: 409 })
      const wb = yield* liveWorkbook(rooms, who, id)
      const file = yield* Effect.promise(() => exportXlsx(wb, langOf(query)))
      return yield* google.createSheet(who.id, meta.value.title, file).pipe(
        Effect.map((url) => HttpServerResponse.jsonUnsafe({ url }, { status: 201 })),
        Effect.catchTag("CalendarFailed", ({ message, reason }) => Effect.as(Effect.logWarning(`google sheet of ${id} failed: ${message}`), HttpServerResponse.jsonUnsafe({ message, ...(reason && { reason }) }, { status: 502 })))
      )
    }).pipe(Effect.orDie)
  )
