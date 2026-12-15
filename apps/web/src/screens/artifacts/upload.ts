// Uploading a file as an artifact: raw bytes to `POST /api/artifacts/upload` (streamed by the engine, hashed while written).
// Like a chat attachment, the page cannot hold the engine's secret, so the shell sends it: `engine_upload` with the route in
// `x-upload-path` (web.ts and the desktop shell's engine_bridge.rs accept only the artifacts upload route there).
import { artifactUploadPath, type ArtifactMeta } from "@zorel/client"
import { platform } from "../../platform"

export async function uploadArtifact(file: File, to: { chat?: string; project?: string; folder?: string; parent?: string } = {}): Promise<ArtifactMeta> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  return platform.call<ArtifactMeta>("engine_upload", bytes, {
    headers: { "x-upload-path": artifactUploadPath(to), "x-file-name": encodeURIComponent(file.name), "x-file-type": file.type || "application/octet-stream" }
  })
}
