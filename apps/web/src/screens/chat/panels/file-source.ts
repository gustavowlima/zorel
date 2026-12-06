// A file of the chat's folder as the viewers' source: bytes, text and sheet rows all come from the engine.
import { kindOfFile } from "@zorel/client"
import type { ViewerSource } from "../../../components/viewers"
import { engine } from "../../../engine"
import { platform } from "../../../platform"
import { baseName } from "./ui"

export function chatFileSource(chatId: string, path: string, version: number, openInApp?: () => void): ViewerSource {
  return {
    // `version` changes when a turn or a git step touched the folder: the viewer reads the file again.
    key: `${chatId}:${path}:${version}`,
    name: baseName(path),
    mime: kindOfFile(path).rule.mime,
    bytes: async () => new Uint8Array(await platform.call<ArrayBuffer | number[]>("engine_download", { path: engine.panels.rawPath(chatId, path) })).buffer as ArrayBuffer,
    text: async () => (await engine.panels.readFile(chatId, path)).contents,
    sheet: () => engine.panels.sheet(chatId, path),
    ...(openInApp ? { openInApp } : {})
  }
}
