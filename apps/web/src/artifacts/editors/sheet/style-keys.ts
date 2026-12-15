// The keyboard chords of the styling tools, one table: the grid matches a key press against it, the dock prints `spec` in
// its tooltips. `code` is the physical key (Shift changes `key`: Shift+1 is "!" on some layouts).
export interface Chord {
  readonly id: string
  /** For `keys()`: "Mod+Shift+L". */
  readonly spec: string
  readonly code: string
  readonly shift: boolean
}

export const CHORDS: readonly Chord[] = [
  { id: "bold", spec: "Mod+B", code: "KeyB", shift: false },
  { id: "italic", spec: "Mod+I", code: "KeyI", shift: false },
  { id: "underline", spec: "Mod+U", code: "KeyU", shift: false },
  { id: "strike", spec: "Mod+Shift+X", code: "KeyX", shift: true },
  { id: "align-left", spec: "Mod+Shift+L", code: "KeyL", shift: true },
  { id: "align-center", spec: "Mod+Shift+E", code: "KeyE", shift: true },
  { id: "align-right", spec: "Mod+Shift+R", code: "KeyR", shift: true },
  { id: "format-general", spec: "Mod+Shift+0", code: "Digit0", shift: true },
  { id: "format-number", spec: "Mod+Shift+1", code: "Digit1", shift: true },
  { id: "format-currency", spec: "Mod+Shift+2", code: "Digit2", shift: true },
  { id: "format-percent", spec: "Mod+Shift+3", code: "Digit3", shift: true },
  { id: "format-date", spec: "Mod+Shift+4", code: "Digit4", shift: true },
  { id: "format-text", spec: "Mod+Shift+5", code: "Digit5", shift: true }
]

/** The tool a Ctrl or Cmd chord runs, if any. */
export const chordAction = (e: { code: string; shiftKey: boolean }): string | undefined => CHORDS.find((c) => c.code === e.code && c.shift === e.shiftKey)?.id
export const chordSpec = (id: string): string | undefined => CHORDS.find((c) => c.id === id)?.spec
