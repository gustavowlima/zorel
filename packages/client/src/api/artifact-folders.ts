// The engine's folder endpoints for the Artefatos screen (spec 044, "Folders"): the tree as a flat list, and its edits.
import { ArtifactFolder, MAX_FOLDER_DEPTH } from "@zorel/contracts/artifact-folders"
import { ArtifactShare } from "@zorel/contracts/share"
import { Schema } from "effect"
import type { Client } from "../client.ts"

export { MAX_FOLDER_DEPTH }
const base = (id: string) => `/api/artifact-folders/${encodeURIComponent(id)}`

export const artifactFoldersApi = (client: Client) => ({
  /** Every folder this person sees, by name. */
  list: () => client.get("/api/artifact-folders", Schema.Array(ArtifactFolder)),
  /** `parentId` null: at the root. `share` absent: private to the creator. Rejects `folder.name_taken`, `folder.depth_exceeded`. */
  create: (name: string, parentId: string | null, share?: typeof ArtifactShare.Type) => client.post("/api/artifact-folders", { name, parentId, ...(share && { share }) }, ArtifactFolder),
  rename: (id: string, name: string) => client.put(`${base(id)}/name`, { name }, ArtifactFolder),
  /** Rejects `folder.cycle`, `folder.depth_exceeded`, `folder.name_taken`, and `folder.widens` (with `gains`) until `confirm` is true. */
  move: (id: string, parentId: string | null, confirm = false) => client.put(`${base(id)}/parent`, { parentId, ...(confirm && { confirm }) }, ArtifactFolder),
  /** The folder's own sharing, with `inherited` from its ancestors. */
  share: (id: string) => client.get(`${base(id)}/share`, ArtifactShare),
  /** Its creator or an admin; sends the whole share. */
  setShare: (id: string, share: typeof ArtifactShare.Type) => client.put(`${base(id)}/share`, share, ArtifactShare),
  /** Its direct artifacts and subfolders move to its parent. */
  remove: (id: string) => client.remove(base(id))
})
