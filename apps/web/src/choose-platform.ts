import type { Platform } from "./platform"
import { createWebPlatform } from "./platform/web"

// The Tauri platform is a dynamic import so a browser never downloads it.
const loadTauri = () => import("./platform/tauri").then((m) => m.tauriPlatform)

/** Inside Tauri the page has `__TAURI_INTERNALS__`; anywhere else the browser's platform is used. */
export function choosePlatform(
  host: object = window,
  load: () => Promise<Platform> = loadTauri,
  web: () => Platform = createWebPlatform
): Promise<Platform> {
  return "__TAURI_INTERNALS__" in host ? load() : Promise.resolve(web())
}
