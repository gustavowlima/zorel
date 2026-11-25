// The phone's way to its desktop through the relay (specs/021-mobile-app/relay.md). A relay device's server is the
// relay's address for that server: https://<relay>/s/<server id>. Each request under that address is sealed inside a
// session the phone opened with its device key, posted to the relay, and answered sealed; the relay carries bytes only.
// The server's identity comes with every session and must match the fingerprint paired with (seal.ts).
import { SocketKind, decodeResponse, decodeSocket, encodeRequest, encodeSocket } from "@zorel/contracts/relay-http"
import { type Channel, startClaim, startHandshake } from "@zorel/contracts/seal"
import { Result } from "effect"
import { Base64, Base64Url } from "effect/encoding"
import { type Device, PairingError } from "./pairing.ts"

export type RelayBase = { readonly origin: string; readonly serverId: string }
type Fetch = (url: string, init: { method: string; body: Uint8Array<ArrayBuffer> }) => Promise<Response>

const enc = new TextEncoder()
const dec = new TextDecoder()
const unb64u = (text: string) => Result.getOrThrow(Base64Url.decode(text))

export const isRelayDevice = (d: Device) => relayBaseOf(d.server) !== undefined

// Why push can't be set up for this phone, or undefined when it can: the app needs an EAS project id, and the push token
// travels to the computer through the relay.
export type PushBlocker = "noProjectId" | "notRelay"
export const pushBlocker = (d: Pick<Device, "server">, projectId: string | undefined): PushBlocker | undefined =>
  !projectId ? "noProjectId" : relayBaseOf(d.server) === undefined ? "notRelay" : undefined

// The relay address of a server: https://<relay>/s/<server id>. undefined for any other address (a server reached directly).
export function relayBaseOf(server: string): RelayBase | undefined {
  try {
    const u = new URL(server)
    const match = /^\/s\/([\w-]+)\/?$/.exec(u.pathname)
    return match?.[1] ? { origin: u.origin, serverId: match[1] } : undefined
  } catch {
    return undefined
  }
}

// One session per server, kept while it works: a request the desktop refuses (a restarted desktop, a revoked phone)
// makes the phone open a new one.
const sessions = new Map<string, Channel>()

async function post(fetchRaw: Fetch, base: RelayBase, body: Uint8Array): Promise<Uint8Array> {
  const res = await fetchRaw(`${base.origin}/s/${base.serverId}/msg`, { method: "POST", body: new Uint8Array(body) })
  if (res.status === 503) throw new Error("zorel: the desktop is not connected to the relay")
  return new Uint8Array(await res.arrayBuffer())
}

async function sessionOf(d: Device, base: RelayBase, fetchRaw: Fetch): Promise<Channel> {
  const known = sessions.get(base.serverId)
  if (known) return known
  const hs = startHandshake({ deviceId: d.deviceId, deviceSecret: unb64u(d.secretKey), serverId: base.serverId })
  const reply = await post(fetchRaw, base, hs.bytes)
  const channel = hs.finish(reply)
  // An empty answer: the desktop doesn't know this phone (removed or never paired). Anything else that fails is not the
  // server the phone was paired with.
  if (!channel) throw new PairingError(reply.length === 0 ? "signed_out" : "wrong_server")
  sessions.set(base.serverId, channel)
  return channel
}

// What the desktop answered to one sealed request, or undefined when it refused it.
async function sendSealed(channel: Channel, base: RelayBase, fetchRaw: Fetch, request: Uint8Array) {
  const answer = channel.open(await post(fetchRaw, base, channel.seal(request)))
  return answer ? decodeResponse(answer) : undefined
}

const NO_BODY = new Set([101, 204, 205, 304])

// The same call as fetch, for a URL under the relay address of a relay device. The desktop's app answers it.
export async function relayCall(d: Device, url: string, init: { method?: string; headers?: HeadersInit; body?: string | Uint8Array | Blob } = {}, fetchRaw: Fetch = fetch): Promise<Response> {
  const base = relayBaseOf(d.server)
  if (!base) throw new Error("zorel: not a relay device")
  const target = new URL(url)
  const path = target.pathname.slice(`/s/${base.serverId}`.length) + target.search
  const headers: Record<string, string> = {}
  new Headers(init.headers).forEach((value, name) => {
    headers[name] = value
  })
  // A picked file (an attachment) comes as a Blob: its bytes go sealed like any body.
  const body = typeof init.body === "string" ? enc.encode(init.body) : init.body instanceof Blob ? new Uint8Array(await init.body.arrayBuffer()) : (init.body ?? new Uint8Array())
  const request = encodeRequest({ method: init.method ?? "GET", path, headers, body })
  let answer = await sendSealed(await sessionOf(d, base, fetchRaw), base, fetchRaw, request)
  if (!answer) {
    sessions.delete(base.serverId)
    answer = await sendSealed(await sessionOf(d, base, fetchRaw), base, fetchRaw, request)
  }
  if (!answer) throw new Error("zorel: the desktop refused the request")
  return new Response(NO_BODY.has(answer.status) ? null : new Uint8Array(answer.body), { status: answer.status, headers: answer.headers })
}

// A relay device's fetch: every call (the API client's, an upload, a session's) goes sealed through relayCall, never as
// plain HTTP to the relay address (it answers only /msg and /ws).
export const relayFetch =
  (d: Device, fetchRaw: Fetch = fetch): typeof fetch =>
  (input, init) =>
    relayCall(d, typeof input === "string" ? input : input instanceof URL ? input.href : input.url, init as Parameters<typeof relayCall>[2], fetchRaw)

// Opens (or keeps) the sealed session with the desktop: the relay device's sign-in. PairingError "signed_out" when the
// desktop no longer knows this phone, "wrong_server" when another server answers.
export async function relayHello(d: Device, fetchRaw: Fetch = fetch): Promise<void> {
  const base = relayBaseOf(d.server)
  if (!base) throw new Error("zorel: not a relay device")
  await sessionOf(d, base, fetchRaw)
}

// A new phone's pairing through the relay: its key is proven in the hello, and the code travels only inside the sealed
// session. `deviceId` and `secretKey` are the phone's own (made at the start of pairing).
export async function claimThroughRelay(
  server: string,
  p: { code: string; name: string; deviceId: string; secretKey: string; model?: string | undefined; os?: string | undefined; installationId?: string | undefined },
  fetchRaw: Fetch = fetch
): Promise<Device> {
  const base = relayBaseOf(server)
  if (!base) throw new PairingError("wrong_server")
  const hs = startClaim({ deviceId: p.deviceId, deviceSecret: unb64u(p.secretKey), serverId: base.serverId })
  const channel = hs.finish(await post(fetchRaw, base, hs.bytes))
  if (!channel) throw new PairingError("wrong_server")
  const claim = encodeRequest({ method: "POST", path: "/relay/claim", headers: { "content-type": "application/json" }, body: enc.encode(JSON.stringify({ code: p.code, name: p.name, kind: "phone", model: p.model, os: p.os, installationId: p.installationId })) })
  const answer = await sendSealed(channel, base, fetchRaw, claim)
  if (!answer || answer.status === 403) throw new PairingError("code_invalid")
  if (answer.status !== 201) throw new PairingError("refused")
  return { server, deviceId: p.deviceId, name: p.name, fingerprint: base.serverId, secretKey: p.secretKey }
}

// A picture of the desktop, as a data URI an image component shows. An image component can't seal its own request, so
// the phone fetches the picture through the relay (sealed) and hands the bytes over.
export async function relayPicture(d: Device, url: string, fetchRaw: Fetch = fetch): Promise<string> {
  const res = await relayCall(d, url, {}, fetchRaw)
  if (!res.ok) throw new Error(`zorel: picture refused (${res.status})`)
  const type = res.headers.get("content-type") ?? "application/octet-stream"
  return `data:${type};base64,${Base64.encode(new Uint8Array(await res.arrayBuffer()))}`
}

type Listener = (event: { readonly type: string; readonly data?: unknown; readonly code?: number; readonly reason?: string }) => void

// A WebSocket-shaped socket (what effect's socket layer takes) over the relay: the first message names the path to open
// on the desktop, and each message after it is sealed. Sends wait for the session; `open` comes when it is ready.
export function relaySocket(d: Device, path: string, deps: { WebSocket?: new (url: string) => WebSocket; fetchRaw?: Fetch; headers?: Record<string, string> } = {}) {
  const base = relayBaseOf(d.server)
  if (!base) throw new Error("zorel: not a relay device")
  const Ctor = deps.WebSocket ?? (globalThis.WebSocket as unknown as new (url: string) => WebSocket)
  const fetchRaw = deps.fetchRaw ?? fetch
  const ws = new Ctor(`${base.origin.replace(/^http/, "ws")}/s/${base.serverId}/ws`)
  ws.binaryType = "arraybuffer"
  const listeners = new Map<string, Array<{ readonly fn: Listener; readonly once: boolean }>>()
  // The on-properties (onopen, onmessage, ...) the browser panel sets, as the DOM socket has them.
  const handlers: Partial<Record<string, Listener>> = {}
  const emit = (type: string, event: { readonly data?: unknown; readonly code?: number; readonly reason?: string } = {}) => {
    handlers[type]?.({ type, ...event })
    for (const l of listeners.get(type) ?? []) {
      if (l.once) listeners.set(type, (listeners.get(type) ?? []).filter((x) => x !== l))
      l.fn({ type, ...event })
    }
  }
  let channel: Channel | undefined
  let closed = false
  const queued: Uint8Array[] = [] // plain messages sent before the session opened, sealed in order when it does

  ws.addEventListener("open", () => {
    sessionOf(d, base, fetchRaw).then(
      (ch) => {
        channel = ch
        ws.send(new Uint8Array(ch.seal(encodeSocket(SocketKind.OPEN, enc.encode(JSON.stringify({ path, headers: deps.headers ?? {} }))))))
        for (const plain of queued.splice(0)) ws.send(new Uint8Array(ch.seal(plain)))
        emit("open")
      },
      () => ws.close(4001, "session refused")
    )
  })
  ws.addEventListener("message", (e) => {
    const sealed = new Uint8Array((e as unknown as { data: ArrayBuffer }).data)
    const plain = channel?.open(sealed)
    const message = plain ? decodeSocket(plain) : undefined
    if (!message) {
      ws.close(1002, "a message that doesn't open")
      return
    }
    // Text as a string, bytes as an ArrayBuffer: what the DOM socket gives, and what the panels read.
    emit("message", { data: message.kind === SocketKind.TEXT ? dec.decode(message.payload) : message.payload.slice().buffer })
  })
  ws.addEventListener("error", () => emit("error"))
  ws.addEventListener("close", (e) => {
    closed = true
    channel = undefined
    const ev = e as unknown as { code?: number; reason?: string }
    emit("close", { code: ev.code ?? 1006, reason: ev.reason ?? "" })
  })

  return {
    binaryType: "arraybuffer",
    get readyState() {
      return closed ? 3 : channel ? 1 : 0
    },
    set onopen(fn: Listener | null | undefined) {
      handlers.open = fn ?? undefined
    },
    set onmessage(fn: Listener | null | undefined) {
      handlers.message = fn ?? undefined
    },
    set onclose(fn: Listener | null | undefined) {
      handlers.close = fn ?? undefined
    },
    set onerror(fn: Listener | null | undefined) {
      handlers.error = fn ?? undefined
    },
    addEventListener(type: string, fn: Listener, options?: { readonly once?: boolean }) {
      listeners.set(type, [...(listeners.get(type) ?? []), { fn, once: options?.once ?? false }])
    },
    removeEventListener(type: string, fn: Listener) {
      listeners.set(type, (listeners.get(type) ?? []).filter((l) => l.fn !== fn))
    },
    send(data: string | Uint8Array) {
      if (closed) return
      const plain = typeof data === "string" ? encodeSocket(SocketKind.TEXT, enc.encode(data)) : encodeSocket(SocketKind.BINARY, data)
      if (channel) ws.send(new Uint8Array(channel.seal(plain)))
      else queued.push(plain)
    },
    close(code?: number, reason?: string) {
      closed = true
      ws.close(code, reason)
    }
  }
}
