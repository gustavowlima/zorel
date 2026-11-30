// The platform the app runs on: each shell entry installs its own (apps/desktop the Tauri one, apps/web the browser's)
// before rendering. Tests install fakes.
import type { Platform } from "./types"

export * from "./types"

/** Until a shell installs its platform, every call fails explicitly. */
const notInstalled: Platform = {
  kind: "tauri",
  call: () => Promise.reject(new Error("no platform installed: call setPlatform() before rendering")),
  openChannel: () => ({ id: Promise.reject(new Error("no platform installed")), mute() {} }),
  supports: () => true
}

let current: Platform = notInstalled

/** Screens call this object; it follows whichever platform is installed. */
export const platform: Platform = {
  get kind() {
    return current.kind
  },
  call: (command, args, options) => current.call(command, args, options),
  openChannel: (command, args, onMessage) => current.openChannel(command, args, onMessage),
  supports: (feature) => current.supports(feature)
}

/** Installs a platform (the web entry, a test); returns the one it replaced. */
export function setPlatform(next: Platform): Platform {
  const before = current
  current = next
  return before
}

