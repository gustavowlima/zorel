// The app's keyboard shortcuts: one registry and the only file that imports the hotkeys library (the swap point).
// Bindings use `Mod` (Cmd on macOS, Ctrl elsewhere). Modifiers match exactly, so Mod+K does not fire with Shift or Alt.
// A binding with Ctrl or Cmd also fires inside fields; a plain key (N) does not, and nothing fires while an IME composes.
// Keycaps come from the same binding through `useShortcutLabel`, never from typed text.
// The i18n strings never write a key: they take `{key}` and the caller passes `keycap(id)`.
import { HotkeysProvider, useFormatForDisplay, useHotkey, type UseHotkeyChordOptions } from "@tanstack/react-hotkeys"

export const SHORTCUTS = {
  palette: "Mod+K",
  sidebar: "Mod+B",
  home: "Mod+N",
  settings: "Mod+,",
  /** Focus the search of the screen (Settings, Memory). */
  find: "Mod+F",
  /** Send the form or dialog the focus is in. */
  submit: "Mod+Enter",
  /** Create the agent, from the New agent modal's form. */
  createAgent: "Mod+Enter",
  /** Find in the open chat. */
  chatFind: "Mod+F",
  /** Find in the document or the sheet, from inside its editor. */
  artifactFind: "Mod+F",
  /** Attach files, from the message box. */
  attach: "Mod+U",
  /** Save the file open in the files panel, from its editor. */
  save: "Mod+S",
  /** Find in files, from the files panel. */
  findInFiles: "Mod+Shift+F",
  newTask: "N"
} as const

export type ShortcutId = keyof typeof SHORTCUTS

/** Runs `run` when the shortcut is pressed. Options: `enabled`, `target` (a ref scopes it to an element), `ignoreInputs`. */
export function useShortcut(id: ShortcutId, run: () => void, options?: UseHotkeyChordOptions) {
  useHotkey(SHORTCUTS[id], run, options)
}

/** The keycap text of a shortcut for this platform: "⌘K" on macOS, "Ctrl+K" elsewhere. */
export function useShortcutLabel(): (id: ShortcutId) => string {
  const format = useFormatForDisplay()
  // The library puts a space after each mac symbol ("⌘ K"); the app writes them tight, as the i18n strings do.
  return (id) => format(SHORTCUTS[id]).replace(/([⌘⌃⌥⇧]) /g, "$1")
}

/** Forces the platform the shortcuts and keycaps use (tests); the app needs no provider, the library detects it. */
export const ShortcutsProvider = HotkeysProvider
