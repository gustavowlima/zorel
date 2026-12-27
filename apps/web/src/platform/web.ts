// The browser's platform (spec 036 D10, spec 037): every command the UI calls has a browser implementation or is refused
// with `UnsupportedError`. The engine is the page's own origin (the session cookie rides on every request); the transport
// is `createWebTransport` from `@zorel/client`. What a browser cannot do is listed in FEATURES, and the UI hides it.
import { createWebTransport, type SocketFactory, type WebTransport, type WebTransportOptions } from "@zorel/client"
import type { CallArgs, CallOptions, ChannelCommand, ChannelHandle, Feature, Platform } from "./types"
import { UnsupportedError } from "./types"
import { noticesAllowed, type PushDoor, showNotice, subscribe, turnNotices } from "./web-app"

/** What a browser can do of the desktop shell's list (the rest needs the desktop app). */
const FEATURES: Record<Feature, boolean> = {
  openAtLogin: false,
  keepAwake: false,
  updates: false,
  places: false,
  teamPairing: false,
  // The phone link is started by the desktop app; a browser cannot pair a phone.
  phoneLink: false,
  folderPicker: false,
  tray: false,
  notifySettingsPage: false
}

declare const __APP_VERSION__: string | undefined

interface WebPlatformOptions extends WebTransportOptions {
  /** Where notification preferences live (default `localStorage`). */
  storage?: Pick<Storage, "getItem" | "setItem">
  /** Test seams for the browser's own doors. */
  open?: (url: string, target: string, features: string) => unknown
  notify?: (title: string, body: string) => void
  notices?: { allowed(): boolean; turn(on: boolean, door: PushDoor): Promise<unknown> }
  chime?: () => void
  download?: (url: string, name: string) => void
  pickFile?: () => Promise<File | null>
  version?: string
  /** Sockets for `/api/terminals` and `/api/browser` (default: a browser WebSocket on this origin). */
  engineSocket?: SocketFactory
}

type Args = Record<string, unknown>
interface Context {
  t: WebTransport
  options: WebPlatformOptions
  /** Stoppers of the RPC streams opened through `engine_stream`, by id. */
  streams: Map<number, () => void>
  sockets: Map<number, { send(text: string): void; close(): void }>
}
type Command = (ctx: Context, args: Args, rest: { body?: Uint8Array; headers?: Record<string, string> }) => Promise<unknown>

const unsupported = (what: string): Command => async () => {
  throw new UnsupportedError(what)
}

const NOTIFY_KEY = "zorel.notify"
const DEFAULT_NOTIFY = { enabled: true, sound: false }

const readNotify = (storage: Pick<Storage, "getItem">) => {
  try {
    return { ...DEFAULT_NOTIFY, ...(JSON.parse(storage.getItem(NOTIFY_KEY) ?? "{}") as object) }
  } catch {
    return DEFAULT_NOTIFY
  }
}

/** A download through a link (the browser's own save). */
function downloadLink(url: string, name: string) {
  const a = document.createElement("a")
  a.href = url
  a.download = name
  a.rel = "noopener"
  document.body.append(a)
  a.click()
  a.remove()
}

/** A file chosen in an `<input type=file>`; null when the person closed it. */
function pickFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input")
    input.type = "file"
    input.onchange = () => resolve(input.files?.[0] ?? null)
    input.oncancel = () => resolve(null)
    input.click()
  })
}

function chime() {
  const Audio = globalThis.AudioContext
  if (!Audio) return
  const ctx = new Audio()
  const tone = ctx.createOscillator()
  const gain = ctx.createGain()
  tone.frequency.value = 880
  gain.gain.setValueAtTime(0.15, ctx.currentTime)
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4)
  tone.connect(gain).connect(ctx.destination)
  tone.start()
  tone.stop(ctx.currentTime + 0.4)
  tone.onended = () => void ctx.close()
}

/** On only when the browser allows it too: a switch that is on and brings nothing would lie. */
const prefsOf = (options: WebPlatformOptions) => {
  const prefs = readNotify(options.storage ?? localStorage)
  return { ...prefs, enabled: prefs.enabled && (options.notices?.allowed ?? noticesAllowed)() }
}

const pushDoor = (t: WebTransport): PushDoor => ({
  key: async () => ((await t.request("GET", "/api/web/push")) as { key: string }).key,
  save: (subscription) => t.request("PUT", "/api/web/push", { subscription })
})

const bytesOf = (raw: Uint8Array | undefined) => {
  if (!raw) throw new Error("the body must be raw bytes")
  return raw as BodyInit
}

function uploadTarget(headers: Record<string, string>): string {
  const path = headers["x-upload-path"]
  if (path === undefined) return `/api/chats/${encodeURIComponent(headers["x-chat-id"] ?? "")}/attachments`
  if (path.split("?")[0] !== "/api/artifacts/upload") throw new Error(`not an upload path: ${path}`)
  return path
}

const COMMANDS: Record<string, Command> = {
  // The engine: the page's own origin.
  engine_base: async ({ options }) => options.origin ?? location.origin,
  engine_request: ({ t }, a) => t.request(a.method as never, a.path as string, a.body),
  engine_rpc: ({ t }, a) => t.rpc(a.tag as never, a.payload),
  engine_stop: async ({ streams }, a) => {
    streams.get(a.id as number)?.()
    streams.delete(a.id as number)
  },
  // A chat attachment (`x-chat-id`) or an artifact (`x-upload-path`: only the artifacts upload route, like the desktop shell).
  engine_upload: async ({ t }, _a, { body, headers = {} }) => {
    const target = uploadTarget(headers)
    const response = await t.raw("POST", target, {
      body: bytesOf(body),
      headers: { "content-type": headers["x-file-type"] ?? "application/octet-stream", "x-file-name": headers["x-file-name"] ?? "file" }
    })
    const text = await response.text()
    if (!response.ok) throw new Error(text || String(response.status))
    return JSON.parse(text) as unknown
  },
  engine_download: async ({ t }, a) => {
    const path = String(a.path)
    if (!path.startsWith("/api/")) throw new Error("only engine paths")
    const response = await t.raw("GET", path)
    if (!response.ok) throw new Error(await response.text())
    return response.arrayBuffer()
  },
  // A copy saved through the browser's own download (it opens it as the person chooses; we never run it).
  open_attachment: async ({ t, options }, a) => {
    const response = await t.raw("GET", `/api/attachments/${encodeURIComponent(String(a.id))}`)
    if (!response.ok) throw new Error(await response.text())
    const url = URL.createObjectURL(await response.blob())
    ;(options.download ?? downloadLink)(url, String(a.name))
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  },
  engine_socket_send: async ({ sockets }, a) => void sockets.get(a.id as number)?.send(String(a.text)),
  engine_socket_close: async ({ sockets }, a) => void sockets.get(a.id as number)?.close(),

  // Links, notices, version.
  open_external: async ({ options }, a) => {
    const url = String(a.url)
    if (!/^https?:\/\//i.test(url.trim())) throw new Error("only web addresses open")
    ;(options.open ?? ((u, target, features) => window.open(u, target, features)))(url, "_blank", "noopener,noreferrer")
  },
  app_version: async ({ options }) => options.version ?? (typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "web"),
  notify_prefs_get: async ({ options }) => prefsOf(options),
  // On: the browser asks the person (first thing, while the press still counts), and the server learns where to reach it.
  notify_prefs_set: async ({ t, options }, a) => {
    const prefs = a.prefs as typeof DEFAULT_NOTIFY
    if (prefs.enabled !== prefsOf(options).enabled) await (options.notices?.turn ?? turnNotices)(prefs.enabled, pushDoor(t))
    ;(options.storage ?? localStorage).setItem(NOTIFY_KEY, JSON.stringify(prefs))
  },
  notify_test: async ({ options }, a) => (options.notify ? options.notify(String(a.title), String(a.body)) : showNotice(String(a.title), String(a.body))),
  notify_chime: async ({ options }) => (options.chime ?? chime)(),
  notify_system_settings_available: async () => false,
  notify_system_settings_open: unsupported("the system's notification settings"),

  // Moving the workspace: a download link, and a file picked in the page.
  workspace_export: async ({ options }) => {
    ;(options.download ?? downloadLink)("/api/workspace/export", "zorel-workspace.tar.gz")
    return true
  },
  workspace_import: async ({ t, options }) => {
    const file = await (options.pickFile ?? pickFile)()
    if (!file) return { status: "cancelled" }
    const response = await t.raw("POST", "/api/workspace/import", { body: file, headers: { "content-type": "application/gzip" } })
    if (response.status >= 400 && response.status < 500) return { status: "notAnExport" }
    const text = await response.text()
    if (!response.ok) throw new Error(text)
    const counts = JSON.parse(text) as { projects?: number; chats?: number }
    return { status: "staged", projects: counts.projects ?? 0, chats: counts.chats ?? 0 }
  },

  // The engine says whether it is a team server: `/api/server` answers `mode: "server"`; a local engine has no such route.
  is_team_server: async ({ t }) => {
    const response = await t.raw("GET", "/api/server").catch(() => null)
    if (!response?.ok) return false
    const info = (await response.json().catch(() => null)) as { mode?: string } | null
    return info?.mode === "server"
  },
  // The web holds no device key, so it cannot pair anything itself.
  team_device: async () => null,
  team_pairing: unsupported("pairing from the browser (it holds no device key)"),
  places_check_server: unsupported("places"),
  places_pair: unsupported("places"),
  read_skill_file: unsupported("reading a file of this computer"),
  app_icon: async () => null,

  // Only a desktop shell.
  pick_folder: unsupported("the system's folder picker"),
  open_at_login_get: unsupported("opening at login"),
  open_at_login_set: unsupported("opening at login"),
  keep_awake_set: unsupported("keeping the computer awake"),
  check_updates: async () => "unsupported"
}

/** The streaming commands: an RPC stream, or a WebSocket to the engine's terminal and browser routes. */
const CHANNELS: Record<ChannelCommand, (ctx: Context, args: Args, emit: (message: unknown) => void, id: number) => void> = {
  engine_stream: ({ t, streams }, a, emit, id) => {
    streams.set(id, t.stream(a.tag as never, a.payload, emit))
  },
  engine_socket_open: ({ t, options, sockets }, a, emit, id) => {
    const path = String(a.path)
    if (!path.startsWith("/api/")) return emit({ kind: "close", code: null })
    const make = options.engineSocket ?? ((url) => new WebSocket(url) as never)
    const ws = make(t.socketUrl(path))
    ws.binaryType = "arraybuffer"
    ws.onopen = () => emit({ kind: "open" })
    ws.onmessage = ({ data }) => emit(typeof data === "string" ? { kind: "text", text: data } : { kind: "binary", bytes: data })
    ws.onclose = ({ code }) => {
      sockets.delete(id)
      // The engine ends a session's sockets with 4401: the page goes to /login.
      if (code === 4401) t.unauthorized()
      emit({ kind: "close", code })
    }
    sockets.set(id, { send: (text) => ws.send(text), close: () => ws.close() })
  }
}

/** The browser's platform on a real page: awake again when the page is, and its notices kept in step with the server. */
export function openWebPlatform(onReconnect: () => void): Platform {
  const web = createWebPlatform({ onReconnect })
  const { wake } = web.transport
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && wake())
  window.addEventListener("pageshow", wake)
  window.addEventListener("online", wake)
  if (prefsOf({}).enabled) subscribe(pushDoor(web.transport)).catch((error) => console.warn("notices:", error))
  return web
}

export function createWebPlatform(options: WebPlatformOptions = {}): Platform & { transport: WebTransport } {
  const t = createWebTransport(options)
  const ctx: Context = { t, options, streams: new Map(), sockets: new Map() }
  let nextId = 0
  return {
    kind: "web",
    transport: t,
    call: async <T>(command: string, args?: CallArgs, callOptions?: CallOptions) => {
      const run = COMMANDS[command]
      if (!run) throw new UnsupportedError(command)
      const raw = args instanceof Uint8Array
      return (await run(ctx, raw ? {} : (args ?? {}), { body: raw ? args : undefined, headers: callOptions?.headers })) as T
    },
    openChannel(command, args, onMessage): ChannelHandle {
      let muted = false
      const id = ++nextId
      CHANNELS[command](ctx, args, (m) => !muted && onMessage(m as never), id)
      return {
        id: Promise.resolve(id),
        mute: () => {
          muted = true
        }
      }
    },
    supports: (feature) => FEATURES[feature]
  }
}
