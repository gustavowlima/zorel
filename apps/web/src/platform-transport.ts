// The Transport every screen uses, over whichever platform runs the app: IPC to the Rust process in Tauri (it holds the
// engine's secret, spec 036 D9), fetch and a WebSocket to /rpc in a browser (spec 037).
import type { Transport } from "@zorel/client"
import { platform } from "./platform"

export const platformTransport: Transport = {
  request: (method, path, body) => platform.call("engine_request", { method, path, body: body ?? null }),
  rpc: (tag, payload) => platform.call("engine_rpc", { tag, payload: payload ?? null }),
  stream: (tag, payload, onItem) => {
    const channel = platform.openChannel("engine_stream", { tag, payload: payload ?? null }, onItem)
    let id: number | undefined
    let stopped = false
    void channel.id.then((opened) => {
      id = opened
      if (stopped) void platform.call("engine_stop", { id: opened })
    })
    return () => {
      stopped = true
      channel.mute()
      if (id !== undefined) void platform.call("engine_stop", { id })
    }
  }
}
