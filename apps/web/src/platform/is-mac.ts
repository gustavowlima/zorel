// The one platform check of the web app. `Mod` and the keycaps ("⌘" or "Ctrl") follow it. The Tauri shell reports the same
// navigator fields as a browser (macOS WKWebView: platform "MacIntel", a "Macintosh" user agent), so one check serves both.
// Guarded for tests and any non-browser render, where `navigator` can be missing. It lives here, in the lowest layer, so the
// Tauri platform can read it too; `shell/platform.ts` re-exports it.

/** True on macOS: `navigator.platform` or the user agent says Mac (the same fields the hotkeys library reads). */
export const IS_MAC: boolean = typeof navigator !== "undefined" && /mac/i.test(`${navigator.platform ?? ""} ${navigator.userAgent ?? ""}`)
