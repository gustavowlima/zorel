// In the desktop app the page cannot hold a WebSocket to the engine (the engine takes its secret in a header and an Origin
// that matches its host; a browser sets neither on a socket), so the Rust shell holds it; on the web the platform opens a
// browser WebSocket on the engine's origin (the session cookie rides on the upgrade). The bridge contract, as the shell
// implements it (src-tauri) and the web platform mimics it:
//
//   engine_socket_open  { path: string, onEvent: Channel<SocketEvent> } -> number   open `path` (an engine path starting
//                         with /api/, query included) with the engine's secret, and stream what happens on `onEvent`
//   engine_socket_send  { id: number, text: string }                     send one text frame up
//   engine_socket_close { id: number }                                   close it (the engine keeps a session running)
//
// SocketEvent (JSON): { kind: "open" } once connected · { kind: "text", text } · { kind: "binary", bytes } a binary frame
// as an ArrayBuffer / Uint8Array / number[] / base64 string · { kind: "close", code: number | null }.
import { platform } from "../../platform"

export type SocketEvent =
  | { kind: "open" }
  | { kind: "text"; text: string }
  | { kind: "binary"; bytes: Uint8Array }
  | { kind: "close"; code: number | null }

export interface SocketHandle {
  send(text: string): void
  close(): void
}

interface SocketBridge {
  open(path: string, onEvent: (event: SocketEvent) => void): SocketHandle
}

/** What the shell may send for a binary frame. */
function toBytes(raw: unknown): Uint8Array {
  if (raw instanceof Uint8Array) return raw
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw)
  if (Array.isArray(raw)) return Uint8Array.from(raw as number[])
  if (typeof raw === "string") return Uint8Array.from(atob(raw), (c) => c.charCodeAt(0))
  throw new Error("socket: a binary frame of an unknown shape")
}

/** The platform's implementation: the shell's three commands in Tauri, a browser WebSocket on the web (see the contract above). */
export const platformSocketBridge: SocketBridge = {
  open(path, onEvent) {
    const channel = platform.openChannel<{ kind: string; text?: string; bytes?: unknown; code?: number | null }>("engine_socket_open", { path }, (event) => {
      if (event.kind === "binary") onEvent({ kind: "binary", bytes: toBytes(event.bytes) })
      else if (event.kind === "text") onEvent({ kind: "text", text: event.text ?? "" })
      else if (event.kind === "close") onEvent({ kind: "close", code: event.code ?? null })
      else if (event.kind === "open") onEvent({ kind: "open" })
    })
    let id: number | undefined
    let closed = false
    const queued: string[] = []
    void channel.id.then(
      (opened) => {
        id = opened
        if (closed) return void platform.call("engine_socket_close", { id })
        queued.splice(0).forEach((text) => void platform.call("engine_socket_send", { id, text }))
      },
      (error: unknown) => {
        console.warn("engine_socket_open", error)
        onEvent({ kind: "close", code: null })
      }
    )
    return {
      send: (text) => (id === undefined ? queued.push(text) : void platform.call("engine_socket_send", { id, text }).catch((e: unknown) => console.warn("engine_socket_send", e))),
      close: () => {
        closed = true
        channel.mute()
        if (id !== undefined) void platform.call("engine_socket_close", { id })
      }
    }
  }
}

let bridge: SocketBridge = platformSocketBridge
export const socketBridge = () => bridge
/** Test seam (and a browser build's own transport). */
export const setSocketBridge = (next: SocketBridge) => {
  bridge = next
}
