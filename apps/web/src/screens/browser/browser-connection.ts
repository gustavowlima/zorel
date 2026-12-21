// The chat browser's socket (packages/contracts/src/browser.ts): GET /api/browser?chat. Up: PanelFrame JSON. Down:
// PanelMessage JSON as text (state, act, previews, error) and the active tab's frames as binary JPEG. A dropped
// connection retries 5 times (500 ms more each). Frames sent before it is open wait for it.
import { socketBridge, type SocketHandle } from "../terminal/socket"

const RETRIES = 5

interface BrowserHandlers {
  onMessage: (message: Record<string, unknown>) => void
  onFrame: (jpeg: Uint8Array) => void
  onClosed: () => void
}

export class BrowserConnection {
  private handle: SocketHandle | undefined
  private tries = 0
  private open = false
  private closed = false
  private queue: string[] = []
  private timer: ReturnType<typeof setTimeout> | undefined

  constructor(
    private readonly chat: string | null,
    private readonly handlers: BrowserHandlers,
    private readonly sleep: (ms: number, then: () => void) => ReturnType<typeof setTimeout> = (ms, then) => setTimeout(then, ms)
  ) {
    this.connect()
  }

  private connect() {
    this.open = false
    const path = this.chat === null ? "/api/settings/meetings/account-browser" : `/api/browser?chat=${encodeURIComponent(this.chat)}`
    this.handle = socketBridge().open(path, (event) => {
      if (this.closed) return
      if (event.kind === "open") {
        this.open = true
        this.tries = 0
        for (const text of this.queue.splice(0)) this.handle?.send(text)
      } else if (event.kind === "text") {
        try {
          this.handlers.onMessage(JSON.parse(event.text) as Record<string, unknown>)
        } catch (error) {
          console.warn("browser: a message that is not JSON", error)
        }
      } else if (event.kind === "binary") {
        this.handlers.onFrame(event.bytes)
      } else {
        this.tries++
        if (this.chat === null || this.tries > RETRIES) {
          this.closed = true
          this.handlers.onClosed()
        } else this.timer = this.sleep(500 * this.tries, () => !this.closed && this.connect())
      }
    })
  }

  send(frame: object) {
    const text = JSON.stringify(frame)
    if (this.open) this.handle?.send(text)
    else this.queue.push(text)
  }

  close() {
    this.closed = true
    clearTimeout(this.timer)
    this.handle?.close()
  }
}
