// One shell (apps/desktop/src/screens/terminal.rs; the web's shell.tsx): a session that lives on the engine, emulated here by
// xterm.js (scrollback 5000, selection, paste, the wheel). Keys go up as input, the size follows the box. Selected text can
// go to the chat ("Add to chat"). Links underline under the pointer: an address opens in the browser, a file path in its
// app. Unmounting only detaches: the session goes on until killed (see `onKill`).
import { engine } from "../../engine"
import { t } from "@zorel/i18n"
import { Button } from "@zorel/ui"
import { FitAddon } from "@xterm/addon-fit"
import { Terminal } from "@xterm/xterm"
import "@xterm/xterm/css/xterm.css"
import { useEffect, useRef, useState } from "react"
import { findLinks } from "./links"
import { TerminalConnection, type Attach } from "./terminal-connection"

const SCROLLBACK = 5000
/** The 16 ANSI colours, tuned to sit on Zorel's code surface. */
const ANSI = ["#1d1f24", "#e06c75", "#98c379", "#e5c07b", "#61afef", "#c678dd", "#56b6c2", "#abb2bf", "#5c6370", "#ff7b86", "#b5e890", "#f0d58a", "#7cc4ff", "#d99cf0", "#6fd2de", "#e6e6e6"]

const token = (name: string, fallback: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback

interface ShellPaneProps {
  chatId: string
  attach: Attach
  /** The pane the keyboard is on (focused when it becomes true). */
  active: boolean
  onAttached: (session: string, n: number) => void
  onEnded: () => void
  onAddToChat?: (text: string) => void
  /** Gives the parent the pane's kill (a shell the person closes ends on the engine). */
  onKill: (kill: () => void) => void
  onFocus?: () => void
}

export function ShellPane({ chatId, attach, active, onAttached, onEnded, onAddToChat, onKill, onFocus }: ShellPaneProps) {
  const host = useRef<HTMLDivElement>(null)
  const term = useRef<Terminal | null>(null)
  const [ended, setEnded] = useState(false)
  const [selection, setSelection] = useState("")
  const callbacks = useRef({ onAttached, onEnded, onKill })
  callbacks.current = { onAttached, onEnded, onKill }

  // biome-ignore lint/correctness/useExhaustiveDependencies: a pane's shell is chosen once, when it is made; `chatId` and `attach` changing must not reconnect it.
  useEffect(() => {
    const node = host.current
    if (!node) return
    const terminal = new Terminal({
      fontFamily: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace',
      fontSize: 12,
      scrollback: SCROLLBACK,
      cursorBlink: true,
      theme: {
        background: token("--color-bg-code", "#16171b"),
        foreground: token("--color-text", "#e6e6e6"),
        cursor: token("--color-text", "#e6e6e6"),
        selectionBackground: token("--color-accent-soft", "#2b3a55"),
        black: ANSI[0], red: ANSI[1], green: ANSI[2], yellow: ANSI[3], blue: ANSI[4], magenta: ANSI[5], cyan: ANSI[6], white: ANSI[7],
        brightBlack: ANSI[8], brightRed: ANSI[9], brightGreen: ANSI[10], brightYellow: ANSI[11], brightBlue: ANSI[12], brightMagenta: ANSI[13], brightCyan: ANSI[14], brightWhite: ANSI[15]
      }
    })
    const fit = new FitAddon()
    terminal.loadAddon(fit)
    terminal.open(node)
    term.current = terminal
    fit.fit()
    const connection = new TerminalConnection(chatId, attach, [terminal.cols, terminal.rows], {
      onAttached: (id, n) => {
        terminal.reset() // the replay that follows is the whole recent screen
        callbacks.current.onAttached(id, n)
      },
      onOutput: (bytes) => terminal.write(bytes),
      onEnded: () => {
        setEnded(true)
        callbacks.current.onEnded()
      }
    })
    callbacks.current.onKill(() => connection.kill())
    const input = terminal.onData((data) => connection.input(data))
    const picked = terminal.onSelectionChange(() => setSelection(terminal.getSelection().trim()))
    const links = terminal.registerLinkProvider({
      provideLinks(row, done) {
        const line = terminal.buffer.active.getLine(row - 1)?.translateToString(true) ?? ""
        done(
          findLinks(line).map((link) => ({
            range: { start: { x: link.start + 1, y: row }, end: { x: link.end, y: row } },
            text: line.slice(link.start, link.end),
            activate: () => {
              const { target } = link
              if (target.kind === "url") window.open(target.url, "_blank", "noopener,noreferrer") // HACK: until the shell gives the page an opener
              else engine.panels.openFile(chatId, target.path).catch((e: unknown) => console.warn("open", target.path, e))
            }
          }))
        )
      }
    })
    // The size follows the box.
    const resize = new ResizeObserver(() => {
      if (node.clientWidth === 0) return // hidden tab
      fit.fit()
      connection.resize(terminal.cols, terminal.rows)
    })
    resize.observe(node)
    return () => {
      resize.disconnect()
      links.dispose()
      picked.dispose()
      input.dispose()
      connection.close() // only detaches: the session goes on
      terminal.dispose()
      term.current = null
    }
  }, [])

  useEffect(() => {
    if (active) term.current?.focus()
  }, [active])

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: only tells the pane it was pressed so the tab can take focus; the terminal inside is the real control.
    <div className="relative min-h-0 flex-1 pt-1 pl-2" onMouseDown={onFocus}>
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the host of the terminal canvas; the label names it for tools that read it. */}
      <div ref={host} className="h-full w-full" aria-label={t("workspace.terminal")} />
      {ended && <p className="absolute bottom-2 left-3 m-0 text-small text-fg-muted">{t("workspace.shellEnded")}</p>}
      {selection && onAddToChat && (
        <Button
          size="sm"
          className="absolute right-3 bottom-2"
          onPress={() => {
            onAddToChat("```\n" + selection + "\n```")
            term.current?.clearSelection()
          }}
        >
          {t("workspace.addToChat")}
        </Button>
      )}
    </div>
  )
}

