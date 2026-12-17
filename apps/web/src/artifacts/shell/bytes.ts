// The bytes of an artifact (current or a version) through the shell: the page cannot hold the engine's secret, so the
// platform fetches them (`engine_download`, the same call the chat Files panel uses).
import { artifactBytesPath } from "@zorel/client"
import { platform } from "../../platform"
import { toBytes } from "../../platform/bytes"

export async function artifactBytes(id: string, version?: number): Promise<ArrayBuffer> {
  const raw = await platform.call<ArrayBuffer | number[]>("engine_download", { path: artifactBytesPath(id, version) })
  return toBytes(raw).buffer as ArrayBuffer
}

/** Saves a copy through the browser's own download link (we never open it ourselves). */
export async function downloadArtifact(id: string, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([await artifactBytes(id)], { type }))
  const link = Object.assign(document.createElement("a"), { href: url, download: name })
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
