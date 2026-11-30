// The platform the app runs on: Tauri by default; the web entry (main-web.tsx) installs the browser's. Tests install fakes.
import { tauriPlatform } from "./tauri"
import type { Platform } from "./types"

export * from "./types"

let current: Platform = tauriPlatform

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

export { tauriPlatform }
