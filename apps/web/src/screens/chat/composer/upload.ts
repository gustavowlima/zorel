// Uploading a file the message carries: raw bytes to `POST /api/chats/:id/attachments`, the name URI-encoded in
// `x-file-name` (the engine's route is not JSON, so it does not go through `engine_request`). The page cannot hold the
// engine's secret, so the shell does the request: the Tauri command `engine_upload` receives the bytes as its raw body
// and these headers, and answers with the attachment's JSON. HACK: that command is the shell slice's to add
// (src-tauri is not this slice's); until it exists an upload fails with an explicit error, never silently.
import { engine } from "../../../engine"
import { platform } from "../../../platform"

/** A media type for a file the browser could not name (the engine stores it with the attachment). */
const TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  bmp: "image/bmp",
  tiff: "image/tiff",
  svg: "image/svg+xml",
  pdf: "application/pdf",
  txt: "text/plain",
  md: "text/markdown",
  csv: "text/csv",
  json: "application/json",
  html: "text/html"
}

/** The file's own type, else one read from its extension, else "application/octet-stream". */
function mimeOf(file: Pick<File, "name" | "type">): string {
  if (file.type) return file.type
  const ext = file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase() : ""
  return TYPES[ext] ?? "application/octet-stream"
}

/** Uploads one file to a chat and returns its attachment id. */
export async function uploadFile(chatId: string, file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const raw = await platform.call<unknown>("engine_upload", bytes, {
    headers: { "x-chat-id": chatId, "x-file-name": encodeURIComponent(file.name), "x-file-type": mimeOf(file) }
  })
  return engine.composer.attachment(raw).id
}
