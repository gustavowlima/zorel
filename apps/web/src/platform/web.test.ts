import { expect, test, vi } from "vitest"
import { createWebPlatform } from "./web"
import { UnsupportedError } from "./types"

class Socket {
  static all: Socket[] = []
  readyState = 1
  binaryType = "blob"
  onopen: ((e: unknown) => void) | null = null
  onmessage: ((e: { data: unknown }) => void) | null = null
  onclose: ((e: { code: number }) => void) | null = null
  sent: string[] = []
  closed = false
  constructor(readonly url: string) {
    Socket.all.push(this)
  }
  send(text: string) {
    this.sent.push(text)
  }
  close() {
    this.closed = true
  }
}

function make(answer: (url: string, init: RequestInit) => Response = () => new Response("{}")) {
  Socket.all = []
  const seen: Array<{ url: string; init: RequestInit }> = []
  const spies = { open: vi.fn(), download: vi.fn(), notify: vi.fn(), chime: vi.fn() }
  const unauthorized = vi.fn()
  const store = new Map<string, string>()
  let allowed = false
  const turned: boolean[] = []
  const platform = createWebPlatform({
    origin: "https://zorel.example",
    fetch: (async (url: string, init: RequestInit) => {
      seen.push({ url, init })
      return answer(url, init)
    }) as unknown as typeof fetch,
    socket: (url) => new Socket(url) as never,
    engineSocket: (url) => new Socket(url) as never,
    onUnauthorized: unauthorized,
    storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v) },
    version: "9.9.9",
    notices: {
      allowed: () => allowed,
      turn: async (on, door) => {
        turned.push(on)
        allowed = on
        await (on ? door.key() : door.save(null))
      }
    },
    ...spies
  })
  return { platform, seen, spies, unauthorized, turned }
}

test("it is the web, and says what a browser cannot do", () => {
  const { platform } = make()
  expect(platform.kind).toBe("web")
  for (const f of ["openAtLogin", "keepAwake", "updates", "places", "teamPairing", "folderPicker", "tray", "notifySettingsPage"] as const) expect(platform.supports(f)).toBe(false)
})

test("engine_request is a fetch with the cookie and CSRF header; engine_base is the origin", async () => {
  const { platform, seen } = make(() => new Response('{"ok":true}'))
  expect(await platform.call("engine_request", { method: "PATCH", path: "/api/agents/1", body: { name: "x" } })).toEqual({ ok: true })
  expect(seen[0]!.url).toBe("https://zorel.example/api/agents/1")
  expect(seen[0]!.init).toMatchObject({ method: "PATCH", credentials: "same-origin", headers: { "x-zorel-csrf": "1" } })
  expect(await platform.call("engine_base")).toBe("https://zorel.example")
})

test("a 401 sends the page to the login", async () => {
  const { platform, unauthorized } = make(() => new Response("", { status: 401 }))
  await expect(platform.call("engine_request", { method: "GET", path: "/api/agents", body: null })).rejects.toThrow()
  expect(unauthorized).toHaveBeenCalled()
})

test("engine_upload posts the raw bytes with the name and type headers and answers the attachment", async () => {
  const { platform, seen } = make(() => new Response('{"id":"a1"}'))
  const bytes = new Uint8Array([1, 2, 3])
  const answer = await platform.call("engine_upload", bytes, { headers: { "x-chat-id": "c 1", "x-file-name": "a%20b.png", "x-file-type": "image/png" } })
  expect(answer).toEqual({ id: "a1" })
  expect(seen[0]!.url).toBe("https://zorel.example/api/chats/c%201/attachments")
  expect(seen[0]!.init.headers).toEqual({ "content-type": "image/png", "x-file-name": "a%20b.png", "x-zorel-csrf": "1" })
  expect(seen[0]!.init.body).toBe(bytes)
})

test("engine_upload honours x-upload-path for the artifacts route only", async () => {
  const { platform, seen } = make(() => new Response('{"id":"art1"}'))
  const bytes = new Uint8Array([1])
  const headers = { "x-file-name": "a.csv", "x-file-type": "text/csv" }
  expect(await platform.call("engine_upload", bytes, { headers: { ...headers, "x-upload-path": "/api/artifacts/upload?chat=c1" } })).toEqual({ id: "art1" })
  expect(seen[0]!.url).toBe("https://zorel.example/api/artifacts/upload?chat=c1")
  await expect(platform.call("engine_upload", bytes, { headers: { ...headers, "x-upload-path": "/api/chats/c1/attachments" } })).rejects.toThrow("not an upload path")
})

test("engine_download returns the bytes of an engine path only", async () => {
  const { platform, seen } = make(() => new Response(new Uint8Array([7, 8])))
  const buffer = await platform.call<ArrayBuffer>("engine_download", { path: "/api/attachments/a1" })
  expect([...new Uint8Array(buffer)]).toEqual([7, 8])
  expect(seen[0]!.init.method).toBe("GET")
  await expect(platform.call("engine_download", { path: "/etc/passwd" })).rejects.toThrow("only engine paths")
})

test("engine_stream is an RPC stream on /rpc, muted and stopped on request", async () => {
  const { platform } = make()
  const got: unknown[] = []
  const handle = platform.openChannel("engine_stream", { tag: "changes", payload: null }, (m) => got.push(m))
  const id = await handle.id
  const rpc = Socket.all[0]!
  expect(rpc.url).toBe("wss://zorel.example/rpc")
  rpc.onopen?.({})
  rpc.onmessage?.({ data: JSON.stringify({ _tag: "Chunk", requestId: "1", values: ["a"] }) })
  expect(got).toEqual(["a"])
  handle.mute()
  rpc.onmessage?.({ data: JSON.stringify({ _tag: "Chunk", requestId: "1", values: ["b"] }) })
  expect(got).toEqual(["a"])
  await platform.call("engine_stop", { id })
  expect(JSON.parse(rpc.sent.at(-1)!)).toEqual({ _tag: "Interrupt", requestId: "1" })
})

test("engine_socket_* is a WebSocket on the same origin: events, send and close", async () => {
  const { platform, unauthorized } = make()
  const events: unknown[] = []
  const handle = platform.openChannel("engine_socket_open", { path: "/api/terminals?chat=c1" }, (e) => events.push(e))
  const id = await handle.id
  const ws = Socket.all[0]!
  expect(ws.url).toBe("wss://zorel.example/api/terminals?chat=c1")
  expect(ws.binaryType).toBe("arraybuffer")
  ws.onopen?.({})
  ws.onmessage?.({ data: "hello" })
  const bytes = new ArrayBuffer(2)
  ws.onmessage?.({ data: bytes })
  await platform.call("engine_socket_send", { id, text: "ls" })
  expect(ws.sent).toEqual(["ls"])
  await platform.call("engine_socket_close", { id })
  expect(ws.closed).toBe(true)
  ws.onclose?.({ code: 4401 })
  expect(unauthorized).toHaveBeenCalled()
  expect(events).toEqual([{ kind: "open" }, { kind: "text", text: "hello" }, { kind: "binary", bytes }, { kind: "close", code: 4401 }])
})

test("a socket path outside /api/ is refused", async () => {
  const { platform } = make()
  const events: unknown[] = []
  platform.openChannel("engine_socket_open", { path: "/rpc" }, (e) => events.push(e))
  expect(events).toEqual([{ kind: "close", code: null }])
  expect(Socket.all).toHaveLength(0)
})

test("links open with noopener and only as web addresses", async () => {
  const { platform, spies } = make()
  await platform.call("open_external", { url: "https://example.com/a" })
  expect(spies.open).toHaveBeenCalledWith("https://example.com/a", "_blank", "noopener,noreferrer")
  await expect(platform.call("open_external", { url: "file:///etc/passwd" })).rejects.toThrow("only web addresses")
})

test("notification preferences are kept in the browser; a test notice and the chime use the browser's doors", async () => {
  const { platform, spies, seen, turned } = make(() => new Response('{"key":"k"}'))
  // Off until the browser allows it, whatever is saved.
  expect(await platform.call("notify_prefs_get")).toEqual({ enabled: false, sound: false })
  await platform.call("notify_prefs_set", { prefs: { enabled: true, sound: false } })
  await platform.call("notify_prefs_set", { prefs: { enabled: true, sound: true } })
  expect(await platform.call("notify_prefs_get")).toEqual({ enabled: true, sound: true })
  await platform.call("notify_prefs_set", { prefs: { enabled: false, sound: true } })
  expect(await platform.call("notify_prefs_get")).toEqual({ enabled: false, sound: true })
  expect(turned).toEqual([true, false]) // the sound alone asks nothing
  expect(seen.map((s) => [s.init.method, s.url.slice(21), s.init.body])).toEqual([["GET", "/api/web/push", undefined], ["PUT", "/api/web/push", '{"subscription":null}']])
  await platform.call("notify_test", { title: "Zorel", body: "Hi" })
  expect(spies.notify).toHaveBeenCalledWith("Zorel", "Hi")
  await platform.call("notify_chime")
  expect(spies.chime).toHaveBeenCalled()
  expect(await platform.call("notify_system_settings_available")).toBe(false)
})

// A local engine has no /api/server: it is not a team server, and a browser never offers the phone link.
test("a local engine is not a team server, and a browser offers no phone link", async () => {
  const { platform } = make(() => new Response("", { status: 404 }))
  expect(await platform.call("is_team_server")).toBe(false)
  expect(platform.supports("phoneLink")).toBe(false)
})

test("version, team and the desktop-only commands", async () => {
  const { platform } = make((url) => (url.endsWith("/api/server") ? new Response("{\"mode\":\"server\"}") : new Response("", { status: 404 })))
  expect(await platform.call("app_version")).toBe("9.9.9")
  expect(await platform.call("is_team_server")).toBe(true)
  expect(await platform.call("team_device")).toBeNull()
  expect(await platform.call("check_updates")).toBe("unsupported")
  expect(await platform.call("app_icon", { path: "/x" })).toBeNull()
  for (const command of ["pick_folder", "open_at_login_set", "keep_awake_set", "team_pairing", "places_pair", "read_skill_file"]) {
    await expect(platform.call(command, {})).rejects.toBeInstanceOf(UnsupportedError)
  }
  await expect(platform.call("no_such_command")).rejects.toBeInstanceOf(UnsupportedError)
})

test("export is a download link; import uploads the picked file and reads the answer", async () => {
  const file = new File([new Uint8Array([1, 2])], "w.tar.gz")
  let status = 200
  let pick: File | null = file
  const seen: Array<{ url: string; init: RequestInit }> = []
  const download = vi.fn()
  const web = createWebPlatform({
    origin: "https://zorel.example",
    fetch: (async (url: string, init: RequestInit) => (seen.push({ url, init }), new Response(status === 200 ? '{"projects":2,"chats":5}' : "{}", { status }))) as never,
    download,
    pickFile: async () => pick
  })
  expect(await web.call("workspace_export")).toBe(true)
  expect(download).toHaveBeenCalledWith("/api/workspace/export", "zorel-workspace.tar.gz")
  expect(await web.call("workspace_import")).toEqual({ status: "staged", projects: 2, chats: 5 })
  expect(seen[0]!.url).toBe("https://zorel.example/api/workspace/import")
  expect(seen[0]!.init.body).toBe(file)
  expect(seen[0]!.init.headers).toEqual({ "content-type": "application/gzip", "x-zorel-csrf": "1" })
  status = 400
  expect(await web.call("workspace_import")).toEqual({ status: "notAnExport" })
  pick = null
  expect(await web.call("workspace_import")).toEqual({ status: "cancelled" })
})
