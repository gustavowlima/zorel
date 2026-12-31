// The browser on the phone (design spec M1–M3 §5.7, M4–M6 §1.1): a chat's browser socket (GET /api/browser?chat=…,
// packages/contracts browser.ts) — its tabs and who holds it as JSON, the active tab's frames as JPEG bytes. Watching
// opens it with the session alone. Taking over reopens it signed, after the phone's lock: a phone drives only from a
// socket it opened signed (security review S4). Handing back reopens it unsigned, so control never outlives the moment
// it was confirmed for. The pure parts are here (tested); the screen is browser-view.tsx.
import { type BrowserAct, type PanelFrame, PanelMessage } from "@zorel/contracts/browser"
import { t } from "@zorel/i18n"
import { Option, Schema } from "effect"
import { Base64 } from "effect/encoding"
import type { Device } from "./pairing"
import { isRelayDevice, relaySocket } from "./relay"

// The state message the server sends, as the contract types it (no copy to drift from it).
export type BrowserState = Extract<typeof PanelMessage.Type, { readonly t: "state" }>

export const browserPath = (chatId: string) => `/api/browser?chat=${encodeURIComponent(chatId)}`

// The time left of a control lease as m:ss, rounded up so it reads 0:01 until the moment it ends; "" when nobody holds it.
export const leaseLeft = (endsAt: number | null, now: number): string => {
  if (endsAt === null) return ""
  const s = Math.max(0, Math.ceil((endsAt - now) / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`
}

const decode = Schema.decodeUnknownOption(PanelMessage)
// One message from the socket's text, if it's one the contract knows.
export function messageOf(text: string): PanelMessage | undefined {
  try {
    return Option.getOrUndefined(decode(JSON.parse(text)))
  } catch {
    return undefined
  }
}

export const frameUri = (jpeg: Uint8Array) => `data:image/jpeg;base64,${Base64.encode(jpeg)}`

// ---------- the socket ----------

export type BrowserHandlers = {
  readonly state: (s: BrowserState) => void
  readonly act: (a: BrowserAct) => void
  readonly previews: (p: Readonly<Record<string, string>>) => void
  readonly error: (message: string) => void
  readonly frame: (uri: string) => void
  readonly closed: (code: number | undefined) => void // not called for close()
}
export interface BrowserSocket {
  readonly send: (f: PanelFrame) => void
  readonly close: () => void
}

// React Native's WebSocket takes handshake headers as a third argument (the bearer, and the signature to drive).
type NativeWebSocket = new (url: string, protocols?: string | string[], options?: { headers?: Record<string, string> }) => WebSocket

// A relay device's browser socket goes through the relay (relay.ts), with the same headers in its open message. The relay's
// socket has the members this screen uses (on-properties, send, close), so it is typed as the DOM socket here.
export function openBrowser(d: Device, chatId: string, headers: Record<string, string>, on: BrowserHandlers): BrowserSocket {
  const ws = (
    isRelayDevice(d)
      ? relaySocket(d, browserPath(chatId), { headers })
      : new (globalThis.WebSocket as unknown as NativeWebSocket)(`${d.server.replace(/^http/, "ws")}${browserPath(chatId)}`, undefined, { headers })
  ) as unknown as WebSocket
  ws.binaryType = "arraybuffer"
  let ended = false
  const waiting: PanelFrame[] = []
  ws.onopen = () => {
    for (const f of waiting.splice(0)) ws.send(JSON.stringify(f))
  }
  ws.onmessage = (e: MessageEvent) => {
    if (typeof e.data === "string") {
      const m = messageOf(e.data)
      if (!m) return
      if (m.t === "state") on.state(m)
      else if (m.t === "act") on.act(m)
      else if (m.t === "previews") on.previews(m.previews)
      else on.error(m.message)
    } else if (e.data instanceof ArrayBuffer) on.frame(frameUri(new Uint8Array(e.data)))
  }
  ws.onclose = (e: CloseEvent) => {
    if (!ended) on.closed(e.code)
  }
  return {
    send: (f) => {
      if (ws.readyState === 1) ws.send(JSON.stringify(f))
      else if (ws.readyState === 0) waiting.push(f)
    },
    close: () => {
      ended = true
      ws.close()
    }
  }
}

// ---------- what the screen shows ----------

// watch: an agent (or nobody) drives and this phone watches, with Take over; control: this phone drives (it opened
// signed and may); watchOnly: in this team only the chat's owner or an admin drives; masked: someone else is typing a
// password, so the frames are theirs alone.
export type Mode = "watch" | "control" | "watchOnly" | "masked"
export function modeOf(s: BrowserState | undefined, signed: boolean): Mode {
  if (!s) return "watch"
  if (signed) return s.mayControl ? "control" : "watchOnly"
  return s.masked ? "masked" : "watch"
}

// "Leo is clicking on “Save prices”": the desktop's words (browser.doing), the element by its name when it has one.
const DOING: Readonly<Record<string, string>> = {
  browser_navigate: "navigate",
  browser_snapshot: "read",
  browser_click: "click",
  browser_type: "type",
  browser_press: "press",
  browser_hover: "hover",
  browser_select: "select",
  browser_scroll: "scroll",
  browser_wait: "wait",
  browser_tabs: "tabs",
  browser_back: "back",
  browser_upload: "upload",
  browser_dialog: "dialog",
  browser_run: "steps"
}
export const doingLine = (a: Pick<BrowserAct, "tool" | "target">, name: string) =>
  `${t(`browser.doing.${(DOING[a.tool] ?? "steps") as "steps"}`, { name })}${a.target ? ` “${a.target}”` : ""}`

// ---------- gestures → frames ----------

// The page fills the width at scale 1; a pinch scales it (1 to 3) around where the fingers are, moving it by (x, y) in
// screen points. Where a finger is on the page is a fraction of the frame, as the socket takes it.
export type Zoom = { readonly scale: number; readonly x: number; readonly y: number }
export type Size = { readonly w: number; readonly h: number }
export const NO_ZOOM: Zoom = { scale: 1, x: 0, y: 0 }
export const MAX_ZOOM = 3

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

export function toFrame(p: { x: number; y: number }, view: Size, zoom: Zoom = NO_ZOOM): { x: number; y: number } {
  return { x: clamp((p.x - zoom.x) / (view.w * zoom.scale), 0, 1), y: clamp((p.y - zoom.y) / (view.h * zoom.scale), 0, 1) }
}

// A pinch by `ratio` around `focal`: the point under the fingers stays put; the page never leaves the screen's edges.
export function pinch(zoom: Zoom, focal: { x: number; y: number }, ratio: number, view: Size): Zoom {
  const scale = clamp(zoom.scale * ratio, 1, MAX_ZOOM)
  const k = scale / zoom.scale
  return {
    scale,
    x: clamp(focal.x - (focal.x - zoom.x) * k, view.w - view.w * scale, 0),
    y: clamp(focal.y - (focal.y - zoom.y) * k, view.h - view.h * scale, 0)
  }
}

export const tapFrame = (p: { x: number; y: number }, view: Size, zoom: Zoom, clicks = 1, button: "left" | "right" = "left"): PanelFrame => ({ t: "click", ...toFrame(p, view, zoom), button, clicks })

export const dragFrame = (does: "down" | "move" | "up", p: { x: number; y: number }, view: Size, zoom: Zoom): PanelFrame => ({ t: "drag", do: does, ...toFrame(p, view, zoom) })

// A drag scrolls the page under it: the finger's travel in screen points becomes the page's pixels (the frame's own
// width over what it takes on screen), the other way round, as a wheel.
export function scrollFrame(at: { x: number; y: number }, view: Size, zoom: Zoom, drag: { dx: number; dy: number }, frameWidth: number | undefined): PanelFrame {
  const k = frameWidth && view.w > 0 ? frameWidth / (view.w * zoom.scale) : 1
  return { t: "wheel", ...toFrame(at, view, zoom), dx: Math.round(-drag.dx * k) || 0, dy: Math.round(-drag.dy * k) || 0 }
}

// The keyboard bar's keys, as Playwright names them (the server presses them as they are).
export const KEYS = [
  { id: "esc", key: "Escape" },
  { id: "tab", key: "Tab" },
  { id: "enter", key: "Enter" },
  { id: "backspace", key: "Backspace" },
  { id: "left", key: "ArrowLeft" },
  { id: "right", key: "ArrowRight" },
  { id: "up", key: "ArrowUp" },
  { id: "down", key: "ArrowDown" },
  { id: "selectAll", key: "ControlOrMeta+A" } // the team computer's own (⌘ on a Mac, Ctrl elsewhere)
] as const
export type KeyId = (typeof KEYS)[number]["id"]
