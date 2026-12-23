// The engine's artifacts endpoints (spec 044): the index, its versions and its shares, as typed calls. File bytes do not
// travel through here: the page uploads and downloads them through the shell with the paths below (like attachments).
import { ArtifactChat, ArtifactMeta, ArtifactShare, ArtifactVersion, type NewArtifact } from "@zorel/contracts/artifacts"
import { ArtifactLink, CreatedLink, type NewLink, type S3Settings, StorageStatus } from "@zorel/contracts/artifact-storage"
import { SheetPreview } from "@zorel/contracts/files"
import { Schema } from "effect"
import type { Client } from "../client"

export interface ArtifactQuery {
  q?: string
  kind?: ArtifactMeta["kind"]
  owner?: string
  chat?: string
  project?: string
  /** A folder id, or "root" for the root only; leave out to list every folder (a search does). */
  folder?: string
  trashed?: boolean
  /** Also the artifacts owned by a document (inline data tables); hidden by default. */
  owned?: boolean
  before?: number
  limit?: number
}

const queryString = (q: ArtifactQuery) => {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(q)) if (value !== undefined && value !== "") params.set(key, key === "trashed" || key === "owned" ? (value ? "1" : "0") : String(value))
  const text = params.toString()
  return text ? `?${text}` : ""
}

const base = (id: string) => `/api/artifacts/${encodeURIComponent(id)}`
/** The bytes of the current version, or of version `v`. */
export const artifactBytesPath = (id: string, v?: number) => `${base(id)}/bytes${v === undefined ? "" : `?v=${v}`}`
/** A live sheet as a file of every tab (xlsx) or of one (csv); `lang` picks how money and dates show. */
export const sheetExportPath = (id: string, query: { format: "xlsx" | "csv"; lang: string; tab?: string }) => `${base(id)}/export?${new URLSearchParams(query)}`
/** A WebP thumbnail of an image artifact: 96, 480 or 960 wide. */
export const artifactThumbPath = (id: string, width: 96 | 480 | 960 = 480) => `${base(id)}/thumb?w=${width}`
/** Where a file is sent (POST, the body is the file; `x-file-name` carries its URI-encoded name). */
export const artifactUploadPath = (to: { chat?: string; project?: string; title?: string; folder?: string; parent?: string } = {}) => `/api/artifacts/upload${queryString(to as ArtifactQuery)}`

export type DateGroupKey = "today" | "week" | "month" | "older"
const DAY = 86_400_000
/** The screen's groups, newest first, empty ones left out: today, the last 7 days, the last 30 days, older. Local days. */
export const groupByDate = <T extends { updatedAt: number }>(items: ReadonlyArray<T>, now = Date.now()): Array<{ key: DateGroupKey; items: T[] }> => {
  const startOfToday = new Date(now).setHours(0, 0, 0, 0)
  const keyOf = (at: number): DateGroupKey => (at >= startOfToday ? "today" : at >= startOfToday - 6 * DAY ? "week" : at >= startOfToday - 29 * DAY ? "month" : "older")
  const groups = new Map<DateGroupKey, T[]>()
  for (const item of items) groups.set(keyOf(item.updatedAt), [...(groups.get(keyOf(item.updatedAt)) ?? []), item])
  return (["today", "week", "month", "older"] as const).flatMap((key) => (groups.has(key) ? [{ key, items: groups.get(key)! }] : []))
}

export const artifactsApi = (client: Client) => ({
  list: (query: ArtifactQuery = {}) => client.get(`/api/artifacts${queryString(query)}`, Schema.Array(ArtifactMeta)),
  get: (id: string) => client.get(base(id), ArtifactMeta),
  create: (input: typeof NewArtifact.Type) => client.post("/api/artifacts", input, ArtifactMeta),
  /** Files an artifact in a folder (`null`: the root). Needs edit on it and on the folder; rejects `folder.not_found`, and `folder.widens` (with `gains`) until `confirm` is true. */
  move: (id: string, folderId: string | null, confirm = false) => client.put(`${base(id)}/folder`, { folderId, ...(confirm && { confirm }) }, ArtifactMeta),
  /** A csv or xlsx artifact parsed by the engine into rows of text, capped (rejects when it is not a sheet). `v`: an older version. */
  sheet: (id: string, v?: number) => client.get(`${base(id)}/sheet${v === undefined ? "" : `?v=${v}`}`, SheetPreview),
  /** A copy of a live sheet in the caller's own Google Sheets; its address. Refused with `reason: "connect"` until they allow it. */
  toGoogleSheets: (id: string, lang: string) => client.post(`${base(id)}/google-sheet?${new URLSearchParams({ lang })}`, {}, Schema.Struct({ url: Schema.String })),
  /** A new live sheet made from a csv or xlsx artifact; the file stays as it is. */
  openAsSheet: (id: string) => client.post(`${base(id)}/as-sheet`, {}, ArtifactMeta),
  trash: (id: string) => client.post(`${base(id)}/trash`, {}, ArtifactMeta),
  restore: (id: string) => client.post(`${base(id)}/untrash`, {}, ArtifactMeta),
  /** Renames an artifact Zorel owns (1 to 200 characters, trimmed by the caller). */
  rename: (id: string, title: string) => client.put(`${base(id)}/title`, { title }, ArtifactMeta),
  remove: (id: string) => client.remove(base(id)),
  versions: (id: string) => client.get(`${base(id)}/versions`, Schema.Array(ArtifactVersion)),
  version: (id: string, n: number) => client.get(`${base(id)}/versions/${n}`, ArtifactVersion),
  restoreVersion: (id: string, n: number) => client.post(`${base(id)}/versions/${n}/restore`, {}, ArtifactMeta),
  /** A named version is kept; `null` takes the name off. */
  nameVersion: (id: string, n: number, name: string | null) => client.put(`${base(id)}/versions/${n}/name`, { name }, ArtifactVersion),
  /** `title`: the copy's title, as the person reads it (the original's when omitted). */
  copyVersion: (id: string, n: number, title?: string) => client.post(`${base(id)}/versions/${n}/copy`, title ? { title } : {}, ArtifactMeta),
  /** The chats this person used for the artifact, last used first; `useChat` records one (the panel opens on it next time). */
  chats: (id: string) => client.get(`${base(id)}/chats`, Schema.Array(ArtifactChat)),
  useChat: (id: string, chatId: string) => client.put(`${base(id)}/chats/${encodeURIComponent(chatId)}`, {}, Schema.Array(ArtifactChat)),
  share: (id: string) => client.get(`${base(id)}/share`, ArtifactShare),
  setShare: (id: string, share: typeof ArtifactShare.Type) => client.put(`${base(id)}/share`, share, ArtifactShare),

  // Public links: the creator or an admin. The token comes back once, in `createLink`.
  links: (id: string) => client.get(`${base(id)}/links`, Schema.Array(ArtifactLink)),
  createLink: (id: string, input: NewLink = {}) => client.post(`${base(id)}/links`, input, CreatedLink),
  revokeLink: (linkId: string) => client.remove(`/api/artifact-links/${encodeURIComponent(linkId)}`),

  // Whether public links are allowed at all: any signed-in person (the storage status below is admin only).
  linksEnabled: () => client.get("/api/artifacts/links-enabled", Schema.Struct({ enabled: Schema.Boolean })).then((r) => r.enabled),

  // Storage backend and the public-links switch: admins only (anyone else gets a 404).
  storage: () => client.get("/api/artifact-storage", StorageStatus),
  configureS3: (settings: S3Settings) => client.put("/api/artifact-storage/s3", settings, StorageStatus),
  testS3: () => client.post("/api/artifact-storage/test", {}, StorageStatus),
  activateStorage: (target: "disk" | "s3") => client.post("/api/artifact-storage/activate", { target }, StorageStatus),
  setPublicLinks: (enabled: boolean) => client.put("/api/artifact-storage/public-links", { enabled }, StorageStatus)
})
