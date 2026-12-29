import { expect, test } from "bun:test"
import { Effect, Stream } from "effect"
import { DataDir } from "#server/storage/data-dir"
import { Engines, type EngineEvent } from "../engines"
import { reviseMeetingNotes } from "./notes"

const revision = { model: "claude-cli/sonnet", markdown: "# Notes", instruction: "Summarize" }
const reviseWith = (event: EngineEvent) => Effect.runPromise(Effect.flip(reviseMeetingNotes(revision, [])).pipe(
  Effect.provideService(Engines, { run: () => Stream.make(event) }),
  Effect.provideService(DataDir, "/tmp")
))

test("notes revision preserves the typed limit and its reset time", async () => {
  const until = Date.now() + 60_000
  expect(await reviseWith({ type: "error", message: "provider error", failure: { reason: "limit", until } }))
    .toMatchObject({ _tag: "MeetingNotesRevisionFailed", reason: "limit", until })
})

test("notes revision distinguishes unstructured billing errors from invalid model output", async () => {
  expect(await reviseWith({ type: "error", message: "429 insufficient_quota" }))
    .toMatchObject({ _tag: "MeetingNotesRevisionFailed", reason: "billing", until: null })
  expect(await reviseWith({ type: "text", delta: "No usable response" }))
    .toMatchObject({ _tag: "MeetingNotesRevisionFailed", reason: "invalid_response", until: null })
})

test("notes revision refuses an agent engine before submitting the transcript", async () => {
  const err = await Effect.runPromise(Effect.flip(reviseMeetingNotes({ ...revision, model: "opencode/default" }, [])).pipe(
    Effect.provideService(Engines, { run: () => { throw new Error("Agent engine must not run") } }),
    Effect.provideService(DataDir, "/tmp")
  ))
  expect(err).toMatchObject({ _tag: "MeetingNotesRevisionFailed", reason: "invalid_request" })
})
