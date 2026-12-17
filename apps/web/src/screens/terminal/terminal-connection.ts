// One shell's socket (packages/contracts/src/terminal.ts; crates/zorel-wire/src/terminal.rs): GET /api/terminals?chat&cols&rows
// [&session | &run | &agent]. Up: {"t":"i",d} input, {"t":"r",c,r} resize, {"t":"k"} kill. Down: {"t":"s",id,n} attached
// (the recent screen's replay follows as bytes) and the shell's output as bytes. Close code 4000: the shell ended. A dropped
// connection retries 5 times (500 ms more each), reattaching to its session.
import { socketBridge, type SocketHandle } from "./socket"

const RETRIES = 5
const ENDED = 4000

/** Which shell a socket opens: a new one, a project script, a session the engine has, or a new one in an agent's worktree. */
export type Attach = { kind: "new" } | { kind: "run"; script: string } | { kind: "session"; id: string } | { kind: "worktree"; agentId: string }

export function terminalPath(chat: string, attach: Attach, cols: number, rows: number): string {
  const query = [`chat=${encodeURIComponent(chat)}`, `cols=${cols}`, `rows=${rows}`]
  if (attach.kind === "session") query.push(`session=${encodeURIComponent(attach.id)}`)
  else if (attach.kind === "run") query.push(`run=${encodeURIComponent(attach.script)}`)
  else if (attach.kind === "worktree") query.push(`agent=${encodeURIComponent(attach.agentId)}`)
  return `/api/terminals?${query.join("&")}`
}

interface ConnectionHandlers {
  onAttached: (id: string, n: number) => void
  onOutput: (bytes: Uint8Array) => void
  onEnded: () => void
}

export class TerminalConnection {
  private handle: SocketHandle | undefined
  private session: string | undefined
  private run: Attach
  private size: [number, number]
  private tries = 0
  private closed = false
  private open = false
  private queue: string[] = []
  private timer: ReturnType<typeof setTimeout> | undefined

  constructor(
    private readonly chat: string,
    attach: Attach,
    size: [number, number],
    private readonly handlers: ConnectionHandlers,
    private readonly sleep: (ms: number, then: () => void) => ReturnType<typeof setTimeout> = (ms, then) => setTimeout(then, ms)
  ) {
    this.run = attach
    this.size = size
    this.session = attach.kind === "session" ? attach.id : undefined
    this.connect()
  }

  private connect() {
    // Once the session has an id a reconnect reattaches to it: a run starts its script on the first connection only.
    const attach: Attach = this.session ? { kind: "session", id: this.session } : this.run
    this.open = false
    this.handle = socketBridge().open(terminalPath(this.chat, attach, this.size[0], this.size[1]), (event) => {
      if (this.closed) return
      if (event.kind === "open") {
        this.open = true
        for (const text of this.queue.splice(0)) this.handle?.send(text)
      } else if (event.kind === "text") {
        const message = safeParse(event.text)
        if (message && typeof message.id === "string") {
          this.tries = 0
          this.session = message.id
          this.handlers.onAttached(message.id, typeof message.n === "number" ? message.n : 1)
          this.send({ t: "r", c: this.size[0], r: this.size[1] })
        }
      } else if (event.kind === "binary") {
        this.handlers.onOutput(event.bytes)
      } else {
        this.dropped(event.code)
      }
    })
  }

  private dropped(code: number | null) {
    if (code === ENDED) return this.end()
    this.tries++
    if (this.tries > RETRIES) return this.end()
    this.timer = this.sleep(500 * this.tries, () => !this.closed && this.connect())
  }

  private end() {
    this.closed = true
    this.handlers.onEnded()
  }

  private send(frame: object) {
    const text = JSON.stringify(frame)
    if (this.open) this.handle?.send(text)
    else this.queue.push(text)
  }

  input(d: string) {
    if (d !== "") this.send({ t: "i", d })
  }

  resize(cols: number, rows: number) {
    if (cols < 2 || rows < 2 || (cols === this.size[0] && rows === this.size[1])) return
    this.size = [cols, rows]
    this.send({ t: "r", c: cols, r: rows })
  }

  /** Ends the session on the engine. */
  kill() {
    this.send({ t: "k" })
  }

  /** The panel is gone: leave the session running. */
  close() {
    this.closed = true
    clearTimeout(this.timer)
    this.handle?.close()
  }
}

function safeParse(text: string): { id?: unknown; n?: unknown } | undefined {
  try {
    return JSON.parse(text) as { id?: unknown; n?: unknown }
  } catch {
    return undefined
  }
}
