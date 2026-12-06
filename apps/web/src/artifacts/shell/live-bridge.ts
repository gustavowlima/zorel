// How a live room's bytes travel in each shell (plan 8). In a browser a WebSocket on the page's own origin (the session
// cookie rides on it). In the desktop shell the page cannot hold the engine's secret, so the Rust side owns the socket:
// `engine_socket_open` streams the frames in (binary ones arrive as base64) and `engine_socket_send_binary` sends one up
// (raw body, the socket id in `x-socket-id`). Frames sent before the socket's id is known wait for it.
import { type LiveBridge, webLiveBridge } from "@zorel/client"
import { type Platform } from "../../platform"
import { toBytes } from "../../platform/bytes"

type Event = { kind: string; bytes?: unknown; code?: number | null }

/** The desktop shell's bridge over the platform's commands. */
export function tauriLiveBridge(platform: Pick<Platform, "call" | "openChannel">): LiveBridge {
  return {
    open(path, onEvent) {
      const channel = platform.openChannel<Event>("engine_socket_open", { path }, (event) => {
        if (event.kind === "binary") onEvent({ kind: "binary", bytes: toBytes(event.bytes) })
        else if (event.kind === "close") onEvent({ kind: "close", code: event.code ?? null })
        else if (event.kind === "open") onEvent({ kind: "open" })
      })
      let id: number | undefined
      let closed = false
      const queued: Uint8Array[] = []
      const push = (bytes: Uint8Array) =>
        void platform.call("engine_socket_send_binary", bytes, { headers: { "x-socket-id": String(id) } }).catch((e: unknown) => console.warn("engine_socket_send_binary", e))
      void channel.id.then(
        (opened) => {
          id = opened
          if (closed) return void platform.call("engine_socket_close", { id })
          queued.splice(0).forEach(push)
        },
        (error: unknown) => {
          console.warn("engine_socket_open", error)
          onEvent({ kind: "close", code: null })
        }
      )
      return {
        send: (bytes) => (id === undefined ? queued.push(bytes) : push(bytes)),
        close: () => {
          closed = true
          channel.mute()
          if (id !== undefined) void platform.call("engine_socket_close", { id })
        }
      }
    }
  }
}

/** The bridge of the running shell. */
export const liveBridgeFor = (platform: Pick<Platform, "kind" | "call" | "openChannel">): LiveBridge =>
  platform.kind === "tauri" ? tauriLiveBridge(platform) : webLiveBridge((path) => new URL(path, location.href.replace(/^http/, "ws")).href)
