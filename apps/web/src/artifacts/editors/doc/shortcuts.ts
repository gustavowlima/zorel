// The key chord of each doc command (Tiptap's defaults), as menu text; a command with none is absent.
import { keys } from "../../shared/shortcut"

const CHORDS: Readonly<Record<string, string>> = {
  paragraph: "Mod+Alt+0", h1: "Mod+Alt+1", h2: "Mod+Alt+2", h3: "Mod+Alt+3", bullets: "Mod+Shift+8", numbers: "Mod+Shift+7", tasks: "Mod+Shift+9",
  quote: "Mod+Shift+B", codeBlock: "Mod+Alt+C", bold: "Mod+B", italic: "Mod+I", underline: "Mod+U", strike: "Mod+Shift+S", code: "Mod+E"
}

/** The chord of a command id as text, or undefined. */
export const chordOf = (id: string): string | undefined => (id in CHORDS ? keys(CHORDS[id]!) : undefined)
