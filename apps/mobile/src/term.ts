// The phone's terminal screen (design spec M4–M6 §1.3), the pure parts: a line screen fed with the shell's output, with
// what a prompt and everyday commands use — colours (ANSI, mapped to the palette by the screen), carriage return,
// backspace, tab, erase in line, the cursor moving along the line, clear screen — and the key bar's bytes. Full-screen
// programs (vim, top) need a real emulator: the desktop's terminal.

export type Ansi = "black" | "red" | "green" | "yellow" | "blue" | "magenta" | "cyan" | "white"
export type Cell = { readonly ch: string; readonly fg?: Ansi | undefined; readonly bold?: boolean | undefined }
export type Span = { readonly text: string; readonly fg?: Ansi | undefined; readonly bold?: boolean | undefined }
export type Term = { readonly lines: ReadonlyArray<ReadonlyArray<Cell>>; readonly col: number; readonly fg?: Ansi | undefined; readonly bold: boolean; readonly pending: string }

export const MAX_LINES = 2000
export const EMPTY_TERM: Term = { lines: [[]], col: 0, bold: false, pending: "" }
const COLORS: ReadonlyArray<Ansi> = ["black", "red", "green", "yellow", "blue", "magenta", "cyan", "white"]

// The escapes, built from their characters (a regex literal with control characters reads as a mistake).
const ESC = String.fromCharCode(27)
const BEL = String.fromCharCode(7)
const CSI = new RegExp(`^${ESC}\\[([?>=]?)([\\d;]*)([@-~])`)
const OSC = new RegExp(`^${ESC}\\][^${BEL}${ESC}]*(?:${BEL}|${ESC}\\\\)`)
const CHARSET = new RegExp(`^${ESC}[()]\\w`)
const SHORT = new RegExp(`^${ESC}[=>78DEM]`)
const PARTIAL = new RegExp(`^${ESC}(?:\\[[?>=]?[\\d;]*|\\][^${BEL}]*|[()])?$`)

// The output so far plus a new chunk (already decoded text). An escape cut at the chunk's end waits for the next.
export function feed(term: Term, chunk: string): Term {
  // Rows are copied only when touched, so an untouched line keeps its identity (the screen skips drawing it again).
  const lines: Cell[][] = [...term.lines] as Cell[][]
  const touched = new Set<number>()
  let row = lines.length - 1
  let col = term.col
  let fg = term.fg
  let bold = term.bold
  const text = term.pending + chunk
  const line = () => {
    if (!touched.has(row)) {
      lines[row] = [...(lines[row] ?? [])]
      touched.add(row)
    }
    return lines[row] as Cell[]
  }
  const put = (ch: string) => {
    const l = line()
    while (l.length < col) l.push({ ch: " " })
    l[col] = { ch, fg, bold: bold || undefined }
    col++
  }
  let i = 0
  let pending = ""
  while (i < text.length) {
    const c = text[i]!
    if (c === ESC) {
      const rest = text.slice(i)
      const csi = CSI.exec(rest)
      if (csi) {
        const [whole, private_, params, final] = csi
        if (!private_) {
          const n = params ? params.split(";").map((p) => Number(p) || 0) : []
          if (final === "m") ({ fg, bold } = sgr(n, fg, bold))
          else if (final === "K") {
            const mode = n[0] ?? 0
            if (mode === 2) {
              lines[row] = []
              touched.add(row)
            }
            else if (mode === 0) line().length = Math.min(line().length, col)
            else for (let k = 0; k < Math.min(col, line().length); k++) line()[k] = { ch: " " }
          } else if (final === "J" && (n[0] === 2 || n[0] === 3)) {
            lines.length = 0
            lines.push([])
            touched.clear()
            touched.add(0)
            row = 0
            col = 0
          } else if (final === "H" || final === "f") {
            // Home (a clear screen's partner): only the line's start is meaningful on a line screen.
            if ((n[0] ?? 1) <= 1 && (n[1] ?? 1) <= 1) col = 0
          } else if (final === "C") col += Math.max(1, n[0] ?? 1)
          else if (final === "D") col = Math.max(0, col - Math.max(1, n[0] ?? 1))
          else if (final === "G") col = Math.max(0, (n[0] ?? 1) - 1)
        }
        i += whole!.length
        continue
      }
      const osc = OSC.exec(rest)
      if (osc) {
        i += osc[0].length // a title or a link: not shown
        continue
      }
      if (CHARSET.test(rest) || SHORT.test(rest)) {
        i += rest[1] === "(" || rest[1] === ")" ? 3 : 2
        continue
      }
      // A sequence cut at the chunk's end (or one this screen doesn't know, if long): keep it for the next chunk.
      if (rest.length < 32 && PARTIAL.test(rest)) {
        pending = rest
        break
      }
      i++
      continue
    }
    if (c === "\r") col = 0
    else if (c === "\n") {
      lines.push([])
      row = lines.length - 1
      touched.add(row)
      col = 0
    } else if (c === "\b") col = Math.max(0, col - 1)
    else if (c === "\t") {
      const to = (Math.floor(col / 8) + 1) * 8
      while (col < to) put(" ")
    } else if (c === BEL || c < " ") {
      // the bell and other controls: nothing to draw
    } else put(c)
    i++
  }
  const over = lines.length - MAX_LINES
  return { lines: over > 0 ? lines.slice(over) : lines, col, fg, bold, pending }
}

function sgr(n: ReadonlyArray<number>, fg: Ansi | undefined, bold: boolean): { fg: Ansi | undefined; bold: boolean } {
  if (n.length === 0) return { fg: undefined, bold: false }
  for (let k = 0; k < n.length; k++) {
    const p = n[k]!
    if (p === 0) {
      fg = undefined
      bold = false
    } else if (p === 1) bold = true
    else if (p === 22) bold = false
    else if (p >= 30 && p <= 37) fg = COLORS[p - 30]
    else if (p >= 90 && p <= 97) fg = COLORS[p - 90]
    else if (p === 39) fg = undefined
    else if (p === 38 || p === 48) k += n[k + 1] === 5 ? 2 : n[k + 1] === 2 ? 4 : 0 // 256 and true colours: skipped
  }
  return { fg, bold }
}

// A line's cells as runs of one style, for drawing.
export function spansOf(line: ReadonlyArray<Cell>): Span[] {
  const out: Array<{ text: string; fg?: Ansi | undefined; bold?: boolean | undefined }> = []
  for (const cell of line) {
    const last = out[out.length - 1]
    if (last && last.fg === cell.fg && last.bold === cell.bold) last.text += cell.ch
    else out.push({ text: cell.ch, fg: cell.fg, bold: cell.bold })
  }
  return out
}

export const textOf = (term: Term) => term.lines.map((l) => l.map((c) => c.ch).join("").trimEnd()).join("\n")

// "Read the last output" for screen readers: the last lines that say something.
export function lastOutput(term: Term, count = 8): string {
  const said = term.lines.map((l) => l.map((c) => c.ch).join("").trim()).filter(Boolean)
  return said.slice(-count).join("\n")
}

// ---------- the key bar ----------

export const KEY_BYTES = { esc: "\x1b", tab: "\t", up: "\x1b[A", down: "\x1b[B", right: "\x1b[C", left: "\x1b[D", pipe: "|", tilde: "~", slash: "/" } as const
export type TermKey = keyof typeof KEY_BYTES | "ctrl"
export const TERM_KEYS: ReadonlyArray<TermKey> = ["esc", "tab", "ctrl", "up", "down", "left", "right", "pipe", "tilde", "slash"]

// Ctrl held, then a letter: its control byte (Ctrl C → \x03). Anything else goes as it is.
export function withCtrl(text: string): string {
  const ch = text.slice(-1).toUpperCase()
  const code = ch.charCodeAt(0)
  return code >= 64 && code <= 95 ? String.fromCharCode(code - 64) : text
}

// How many columns and rows fit (monospace cells are about 0.6 of the font size wide).
export const gridOf = (width: number, height: number, fontSize: number, lineHeight: number) => ({
  c: Math.max(20, Math.min(1000, Math.floor(width / (fontSize * 0.6)))),
  r: Math.max(5, Math.min(500, Math.floor(height / lineHeight)))
})

export const terminalPath = (chatId: string, size: { c: number; r: number }, session?: string) =>
  `/api/terminals?chat=${encodeURIComponent(chatId)}&cols=${size.c}&rows=${size.r}${session ? `&session=${encodeURIComponent(session)}` : ""}`
