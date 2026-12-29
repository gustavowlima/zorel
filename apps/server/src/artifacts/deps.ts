// What the artifact modules need from the server, handed in once (dependency inversion: tests pass fakes, the layer
// passes the real store, the blob store, the data folder and the chat-folder lookup).
import type { Effect } from "effect"
import type { Repository } from "../db"
import type { Backends } from "./blob-store/blob-store"

export interface Deps {
  readonly store: Repository
  /** New objects go to the active backend; a read follows the version row's `storage`. */
  readonly blobs: Backends
  readonly dataDir: string
  /** The folder a chat works in (workspace.ts), undefined when the chat or the workspace service is not there. */
  readonly chatRoot: (chatId: string) => Effect.Effect<string | undefined>
}

/**
 * A new object store key for one saved version: `<workspace>/<artifact>/<uuid>`, not tied to the version number, so the
 * bytes go in before the number is taken. A row keeps its key (older ones end in `v<n>`). Server-made, never from a client.
 */
// ponytail: one workspace per server today; the segment keeps the key shape of the spec for when there are several.
export const WORKSPACE_KEY = "w"
export const blobKey = (artifactId: string) => `${WORKSPACE_KEY}/${artifactId}/${crypto.randomUUID()}`
/** The cap of one uploaded object or saved version. */
export const MAX_ARTIFACT_BYTES = 200 * 1024 * 1024
