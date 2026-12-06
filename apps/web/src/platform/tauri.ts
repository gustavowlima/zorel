// The Tauri shell's platform: invoke and Channel, exactly as the screens used them before the split.
import { Channel, invoke } from "@tauri-apps/api/core"
import { IS_MAC } from "./is-mac"
import type { Platform } from "./types"

/** Which argument carries the channel, per streaming command (the names `src-tauri` declares). */
const CHANNEL_ARG: Record<"engine_stream" | "engine_socket_open", string> = { engine_stream: "onItem", engine_socket_open: "onEvent" }

// macOS draws the window controls over the page (tauri.conf.json: titleBarStyle Overlay): the shell leaves room for them.
if (IS_MAC) document.documentElement.dataset.titlebar = "overlay"

export const tauriPlatform: Platform = {
  kind: "tauri",
  call: (command, args, options) => invoke(command, args as never, options as never),
  openChannel(command, args, onMessage) {
    const channel = new Channel<never>()
    channel.onmessage = onMessage
    return {
      id: invoke<number>(command, { ...args, [CHANNEL_ARG[command]]: channel }),
      mute: () => {
        channel.onmessage = () => {}
      }
    }
  },
  supports: () => true
}
