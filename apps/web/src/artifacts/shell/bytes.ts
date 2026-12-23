// The bytes of an artifact (current or a version) through the shell: the page cannot hold the engine's secret, so the
// platform fetches them (`engine_download`, the same call the chat Files panel uses).
import { artifactBytesPath, sheetExportPath } from "@zorel/client"
import { locale } from "@zorel/i18n"
import { platform } from "../../platform"
import { toBytes } from "../../platform/bytes"

const download = async (path: string): Promise<ArrayBuffer> => toBytes(await platform.call<ArrayBuffer | number[]>("engine_download", { path })).buffer as ArrayBuffer
export const artifactBytes = (id: string, version?: number): Promise<ArrayBuffer> => download(artifactBytesPath(id, version))

/** Saves a copy through the browser's own download link (we never open it ourselves). */
function save(bytes: ArrayBuffer, name: string) {
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }))
  const link = Object.assign(document.createElement("a"), { href: url, download: name })
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
export const downloadArtifact = async (id: string, name: string) => save(await artifactBytes(id), name)
/** A live sheet as a file: every tab in xlsx, or one tab (the first when none is named) in csv. */
export const downloadSheet = async (a: { id: string; title: string }, format: "xlsx" | "csv", tab?: string) =>
  save(await download(sheetExportPath(a.id, { format, lang: locale(), ...(tab !== undefined ? { tab } : {}) })), `${a.title}.${format}`)
