// What the artifact modules need from the server, handed in once (dependency inversion: tests pass fakes, the layer
// passes the real store, the blob store, the data folder and the chat-folder lookup).
import type { Effect } from "effect"
import type { Repository } from "../db.ts"
import type { Backends } from "./blob-store/blob-store.ts"

export interface Deps {
  readonly store: Repository
  /** New objects go to the active backend; a read follows the version row's `storage`. */
  readonly blobs: Backends
  readonly dataDir: string
  /** The folder a chat works in (workspace.ts), undefined when the chat or the workspace service is not there. */
  readonly chatRoot: (chatId: string) => Effect.Effect<string | undefined>
}

/** One object store key per saved version: `<workspace>/<artifact>/v<n>`. Server-made, never from a client. */
// ponytail: one workspace per server today; the segment keeps the key shape of the spec for when there are several.
export const WORKSPACE_KEY = "w"
export const blobKey = (artifactId: string, n: number) => `${WORKSPACE_KEY}/${artifactId}/v${n}`
/** The cap of one uploaded object or saved version. */
export const MAX_ARTIFACT_BYTES = 200 * 1024 * 1024
