// References between artifacts (specs/044-artifacts/embedded-references.md): resolving what a board or a doc points at, and where
// an artifact is used. A resolve is one call for many references (the engine caps it); the answer keeps the order of the question.
import { type ArtifactRef, MAX_RESOLVE, RESOLVE_PATH, ResolveAnswer, UsedIn } from "@zorel/contracts/refs"
import { Schema } from "effect"
import type { Client } from "../client.ts"

export const refsApi = (client: Client) => ({
  /** Up to 50 references per call (more is split by the caller); each answer says `ok` or why not, per viewer. */
  resolve: (refs: ReadonlyArray<ArtifactRef>) => client.post(RESOLVE_PATH, { refs: refs.slice(0, MAX_RESOLVE) }, ResolveAnswer).then((answer) => answer.refs),
  /** The artifacts that embed this one (the ones the reader may see). */
  usedIn: (id: string) => client.get(`/api/artifacts/${encodeURIComponent(id)}/used-in`, Schema.Array(UsedIn))
})
