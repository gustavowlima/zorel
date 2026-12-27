// The phone reads artifacts (spec 044, read-only): the index and the bytes of a version. Only GETs live here, which the
// capability table leaves as `read`: the phone never calls an artifact route that changes something.
import { ArtifactMeta } from "@zorel/contracts/artifacts"
import { Schema } from "effect"
import { Base64 } from "effect/encoding"
import type { Device } from "./pairing"
import { isRelayDevice, relayPicture } from "./relay"
import { authedFetch } from "./server"

const decodeList = Schema.decodeUnknownSync(Schema.Array(ArtifactMeta))
const LIST_LIMIT = 100

async function get(d: Device, path: string): Promise<Response> {
  const res = await authedFetch(d, `${d.server}${path}`)
  if (!res.ok) throw new Error(`zorel: artifact read refused (${res.status})`)
  return res
}

export const listArtifacts = async (d: Device): Promise<ReadonlyArray<ArtifactMeta>> => decodeList(await (await get(d, `/api/artifacts?limit=${LIST_LIMIT}`)).json())

const decodeOne = Schema.decodeUnknownSync(ArtifactMeta)
export const getArtifact = async (d: Device, id: string): Promise<ArtifactMeta> => decodeOne(await (await get(d, `/api/artifacts/${encodeURIComponent(id)}`)).json())

/** The current version's bytes as text (documents are Markdown, sheets and boards JSON). */
export const artifactText = async (d: Device, id: string): Promise<string> => (await get(d, `/api/artifacts/${encodeURIComponent(id)}/bytes`)).text()

/** An image artifact, or the small picture the server keeps of one, as a data URI, the way chat pictures show. */
export const artifactPicture = (d: Device, id: string): Promise<string> => pictureAt(d, `/api/artifacts/${encodeURIComponent(id)}/bytes`)
export const artifactThumb = (d: Device, id: string): Promise<string> => pictureAt(d, `/api/artifacts/${encodeURIComponent(id)}/thumb?w=480`)
async function pictureAt(d: Device, path: string): Promise<string> {
  if (isRelayDevice(d)) return relayPicture(d, `${d.server}${path}`)
  const res = await get(d, path)
  return `data:${res.headers.get("content-type") ?? "application/octet-stream"};base64,${Base64.encode(new Uint8Array(await res.arrayBuffer()))}`
}
