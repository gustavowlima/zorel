// Sheets from files (spec 044 + 043): a csv or xlsx artifact read as rows for the viewers, and "open as a sheet", which
// makes a new live sheet from it. Both start from `ArtifactReader.open`, so access is the service's (not allowed = 404).
import type { ArtifactMeta } from "@zorel/contracts/artifacts"
import { kindOfFile } from "@zorel/contracts/content-kind"
import type { SheetPreview } from "@zorel/contracts/files"
import { Effect, Schema } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import type { Rooms } from "../live/rooms.ts"
import { bytesOf } from "./blob-store/blob-store.ts"
import { readSheet } from "../sheet-read.ts"
import { sheetExcerpt } from "./excerpt.ts"
import { importedWorkbook, previewOfSnapshot, snapshotBytes } from "./kinds/sheet.ts"
import { personOf } from "./person.ts"
import type { ArtifactReaderShape, ArtifactWriterShape, Principal } from "./service.ts"

const idOnly = Schema.Struct({ id: Schema.String })
const notFound = () => HttpServerResponse.empty({ status: 404 })

/** The sheet kind of a file by its name and type, or undefined when it is not a csv or an xlsx. */
const sheetKind = (name: string, contentType: string) => {
  const { kind } = kindOfFile(name, contentType)
  return kind === "csv" || kind === "sheet" ? kind : undefined
}

/** Reads artifact `id` (current version, or `v`) as a sheet preview: undefined = not found, "unsupported" = not a sheet, "unreadable". */
const preview = (reader: ArtifactReaderShape, who: Principal, id: string, v?: number) =>
  Effect.gen(function* () {
    const opened = yield* reader.open(who, id, v).pipe(Effect.option)
    if (opened._tag === "None") return undefined
    const kind = sheetKind(opened.value.name, opened.value.contentType)
    // A live sheet's saved versions are our own JSON: the same viewer reads them through their cached values.
    if (!kind && opened.value.contentType !== "application/json") return "unsupported" as const
    const blob = yield* opened.value.body().pipe(Effect.option)
    if (blob._tag === "None") return undefined
    const bytes = yield* bytesOf(blob.value)
    if (!kind) {
      const saved = previewOfSnapshot(bytes)
      return saved ? { sheet: saved, name: opened.value.name } : ("unsupported" as const)
    }
    return yield* Effect.try(() => ({ sheet: readSheet(bytes, kind), name: opened.value.name }))
  }).pipe(
    Effect.tapError((error) => Effect.logWarning(`artifact sheet read failed: ${String(error)}`)),
    Effect.orElseSucceed(() => "unreadable" as const)
  )

const title = (name: string) => name.replace(/\.[^./\\]+$/, "").trim() || "Sheet"

export const artifactSheetRead = (reader: ArtifactReaderShape) =>
  HttpRouter.add(
    "GET",
    "/api/artifacts/:id/sheet",
    Effect.gen(function* () {
      const { id } = yield* HttpRouter.schemaPathParams(idOnly)
      const v = new URL((yield* HttpServerRequest.HttpServerRequest).url, "http://x").searchParams.get("v")
      const got = yield* Effect.flatMap(personOf, (who) => preview(reader, who, id, v === null ? undefined : Number(v)))
      if (got === undefined) return notFound()
      if (got === "unsupported") return HttpServerResponse.empty({ status: 415 })
      if (got === "unreadable") return HttpServerResponse.empty({ status: 422 })
      return yield* HttpServerResponse.json(got.sheet satisfies SheetPreview)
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
      const got = yield* preview(reader, who, id)
      if (got === undefined) return notFound()
      if (got === "unsupported") return HttpServerResponse.empty({ status: 415 })
      if (got === "unreadable") return HttpServerResponse.empty({ status: 422 })
      const source: ArtifactMeta = yield* reader.get(who, id)
      const made = yield* Effect.gen(function* () {
        const meta = yield* writer.create(who, { kind: "sheet", title: title(got.name), ...(source.chatId && { chatId: source.chatId }), ...(source.projectId && { projectId: source.projectId }) })
        const bytes = snapshotBytes(importedWorkbook(got.sheet))
        yield* writer.writeVersion(who, meta.id, { bytes, contentType: "application/json", author: { type: "person", id: who.id }, excerpt: sheetExcerpt({ bytes, contentType: "application/json" }) })
        yield* rooms.restore(who, meta.id, bytes) // the live state starts from the file, not from an empty sheet
        return yield* reader.get(who, meta.id)
      }).pipe(Effect.option)
      return made._tag === "None" ? notFound() : HttpServerResponse.jsonUnsafe(made.value, { status: 201 })
    }).pipe(Effect.orDie)
  )
