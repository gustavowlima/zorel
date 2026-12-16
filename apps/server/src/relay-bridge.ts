// The server's end of the relay (specs/021-mobile-app/relay.md, step 2). The server keeps one outbound WebSocket to the
// relay, signed in with its identity key, and answers what phones send through it: a hello (a new session, when the
// device is one this server knows), a claim (a new phone pairing with a one-time code, sealed), or a sealed request (run
// through the server's own app, answered sealed). A socket (/rpc, the browser) is carried the same way. The same rules
// as the server's own guard apply: a signature that is wrong is refused; a request that decides for everyone needs the
// phone's signature (the lock's proof); a browser socket drives only when it was opened signed.
// Frames match apps/relay/src/protocol.ts.
import { adminCheck, canonicalPath, phoneCheck, SIGNED_CAPABILITIES, capabilityOf } from "@zorel/contracts/capabilities"
import { type RelayRequest, SocketKind, decodeRequest, decodeSocket, encodeResponse, encodeSocket } from "@zorel/contracts/relay-http"
import { type Channel, acceptClaim, acceptHandshake } from "@zorel/contracts/seal"
import { Effect, Fiber, type Scope } from "effect"
import { clip } from "./pairing.ts"
import { isPushToken } from "./push.ts"

const HELLO = 0x01
const SEALED = 0x03
const CLAIM = 0x04
const ID_BYTES = 16 // a request's id on the relay
const REQUEST = 0 // relay → server
const RESPONSE = 1 // server → relay
const OPEN = 2 // relay → server: a phone's socket opened
const UP = 3 // relay → server: a message from the phone's socket
const DOWN = 4 // server → relay: a message for the phone's socket
const CLOSE = 5 // either way: the socket ended
const SESSION_MS = 60 * 60_000 // a session unused for an hour is forgotten; the phone opens a new one
const REFUSED = new Uint8Array() // the answer to a refused request: nothing
const HOP_BY_HOP = new Set(["host", "connection", "content-length", "origin"])
const SIGNED_RPC = new Set(["decide"]) // the RPC call that decides for everyone: a phone's socket that isn't signed is closed on it
const BROWSER = "/api/browser" // the browser socket: a phone drives it only from a socket it opened signed
const SOCKETS = new Set(["/rpc", BROWSER, "/api/terminals"]) // the only ones a phone opens

export type PairingClaim = { readonly deviceId: string; readonly publicKey: Uint8Array; readonly code: string; readonly name: string; readonly kind: "phone"; readonly model?: string | undefined; readonly os?: string | undefined; readonly installationId?: string | undefined }
// "valid": signed by an active device and fresh; "invalid": signed, but wrong, stale, replayed or from an unknown device; "absent": not signed.
export type Signature = "absent" | "valid" | "invalid"

export type BridgeKeys = {
  readonly serverId: string
  readonly publicPoint: Uint8Array // the identity key as a point: a reply carries it, the phone checks it against serverId
  readonly publicJwk: JsonWebKey
  readonly sign: (text: string) => Promise<Uint8Array> // a promise: the shared sealing code (contracts/seal.ts) waits for one
  readonly deviceKeyOf: (deviceId: string) => Uint8Array | undefined
  readonly claim: (claim: PairingClaim) => boolean // stores the device when the code is good; false otherwise
  readonly seen?: (deviceId: string) => void // a phone signed in: its last use is now
  readonly pushToken?: (deviceId: string, token: string) => void // spec 030 (D15): the phone's Expo push token
  readonly signature: (deviceId: string, method: string, path: string, headers: Readonly<Record<string, string | undefined>>, body: Uint8Array) => Effect.Effect<Signature>
  readonly serve: (request: Request) => Effect.Effect<Response, unknown>
  readonly local: { readonly base: string; readonly headers: () => Record<string, string> } // this server's own loopback, with the session secret
}

type Session = { readonly deviceId: string; readonly channel: Channel; used: number; readonly claim?: { readonly deviceId: string; readonly publicKey: Uint8Array } }

// What a socket's OPEN names: a path on this server (never another origin), and the headers the phone sends with it (the
// bearer, and the signature that proves the lock). The session secret is this server's own: it is set after them.
const openOf = (payload: Uint8Array): { path: string; headers: Record<string, string> } | undefined => {
  try {
    const { path, headers } = JSON.parse(new TextDecoder().decode(payload)) as { path?: unknown; headers?: unknown }
    if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//")) return undefined
    const sent = typeof headers === "object" && headers !== null ? Object.entries(headers).filter((e): e is [string, string] => typeof e[1] === "string") : []
    return { path, headers: Object.fromEntries(sent.filter(([name]) => !HOP_BY_HOP.has(name.toLowerCase()))) }
  } catch {
    return undefined
  }
}

// Whether an RPC message (effect/rpc's JSON: one, or several in an array) calls one that decides for everyone. One that
// can't be read here is taken as if it did: the server may read it some other way.
const decidesForEveryone = (payload: Uint8Array): boolean => {
  try {
    const messages = [JSON.parse(new TextDecoder().decode(payload)) as unknown].flat()
    return messages.some((m) => SIGNED_RPC.has(String((m as { tag?: unknown } | null)?.tag)))
  } catch {
    return true
  }
}

// The browser's state message with control taken away. The desktop answers its own owner, so it says the owner may drive;
// a phone that didn't sign its socket is told the truth here (its frames are not carried, see socketUp).
export function withoutControl(text: string): string {
  try {
    const message = JSON.parse(text) as { t?: unknown; mayControl?: unknown }
    return message.t === "state" ? JSON.stringify({ ...message, mayControl: false }) : text
  } catch {
    return text
  }
}

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")
const frame = (id: Uint8Array, kind: number, payload: Uint8Array = new Uint8Array()) => {
  const out = new Uint8Array(ID_BYTES + 1 + payload.length)
  out.set(id, 0)
  out[ID_BYTES] = kind
  out.set(payload, ID_BYTES + 1)
  return out
}
const json = (status: number, body: unknown) => encodeResponse({ status, headers: { "content-type": "application/json" }, body: new TextEncoder().encode(JSON.stringify(body)) })
const bodyJson = (bytes: Uint8Array): unknown => {
  try {
    return bytes.length > 0 ? JSON.parse(new TextDecoder().decode(bytes)) : undefined
  } catch {
    return undefined
  }
}

// What a socket's callback starts runs as a fiber of the scope, with the scope's own logger.
export const scopedFork = Effect.gen(function* () {
  const scope = yield* Effect.scope
  const run = Effect.runForkWith(yield* Effect.context<never>())
  return <A, E>(work: Effect.Effect<A, E>): Fiber.Fiber<A, E> => Fiber.runIn(run(work), scope)
})

// Bridge-level answers, without the socket: what the relay forwards as one request, and what goes back. It lives in its
// scope: closing it ends every socket a phone has open through it.
export const createBridge = Effect.fnUntraced(function* (keys: BridgeKeys, now: () => number = Date.now) {
  const fork = yield* scopedFork
  const sessions = new Map<string, Session>()

  // The request runs through the server's own app. A failure in it answers 500, sealed like any other answer.
  const serveRequest = (r: RelayRequest): Effect.Effect<Uint8Array> => Effect.gen(function* () {
    const headers = Object.fromEntries(Object.entries(r.headers).filter(([name]) => !HOP_BY_HOP.has(name.toLowerCase())))
    const init: RequestInit = { method: r.method, headers }
    if (r.method !== "GET" && r.method !== "HEAD") init.body = new Uint8Array(r.body) // a copy with its own buffer, for fetch
    const res = yield* keys.serve(new Request(new URL(r.path, "http://zorel.local"), init))
    return encodeResponse({ status: res.status, headers: Object.fromEntries(res.headers), body: new Uint8Array(yield* Effect.tryPromise(() => res.arrayBuffer())) })
  }).pipe(Effect.catchCause((cause) => Effect.as(Effect.logWarning("phone link: the app didn't answer a phone's request", cause), encodeResponse({ status: 500, headers: {}, body: new Uint8Array() }))))

  // The claim: a pairing code and the name of the phone. Its answer is the only thing a claim session carries.
  function claimRequest(r: RelayRequest, s: { readonly claim: NonNullable<Session["claim"]> }): Uint8Array {
    let body: { code?: unknown; name?: unknown; kind?: unknown; model?: unknown; os?: unknown; installationId?: unknown }
    try {
      body = JSON.parse(new TextDecoder().decode(r.body))
    } catch {
      return json(400, { error: "bad_claim" })
    }
    if (typeof body.code !== "string" || typeof body.name !== "string" || body.kind !== "phone") {
      return json(400, { error: "bad_claim" })
    }
    const claimed = keys.claim({ deviceId: s.claim.deviceId, publicKey: s.claim.publicKey, code: body.code, name: body.name, kind: "phone", model: clip(body.model, 80), os: clip(body.os, 80), installationId: clip(body.installationId, 80) })
    return claimed ? json(201, { deviceId: s.claim.deviceId }) : json(403, { error: "code_refused" })
  }

  function pushTokenRequest(r: RelayRequest, deviceId: string): Uint8Array {
    let token: unknown
    try {
      token = (JSON.parse(new TextDecoder().decode(r.body)) as { token?: unknown }).token
    } catch {
      return json(400, { error: "bad_token" })
    }
    if (!isPushToken(token) || !keys.pushToken) return json(400, { error: "bad_token" })
    keys.pushToken(deviceId, token)
    return json(200, { ok: true })
  }

  // The answer to one request the relay forwarded. An empty answer refuses it.
  const answer = Effect.fnUntraced(function* (body: Uint8Array): Effect.fn.Return<Uint8Array> {
    const t = now()
    for (const [key, s] of sessions) if (t - s.used > SESSION_MS) sessions.delete(key)
    if (body[0] === HELLO) {
      const accepted = yield* Effect.promise(() => acceptHandshake(body, keys))
      if (!accepted) return REFUSED
      sessions.set(accepted.channel.id, { deviceId: accepted.deviceId, channel: accepted.channel, used: t })
      keys.seen?.(accepted.deviceId)
      return accepted.reply
    }
    if (body[0] === CLAIM) {
      const accepted = yield* Effect.promise(() => acceptClaim(body, keys))
      if (!accepted) return REFUSED
      sessions.set(accepted.channel.id, { deviceId: accepted.deviceId, channel: accepted.channel, used: t, claim: { deviceId: accepted.deviceId, publicKey: accepted.publicKey } })
      return accepted.reply
    }
    if (body[0] !== SEALED) return REFUSED
    const key = hex(body.subarray(1, 1 + 16))
    const session = sessions.get(key)
    const plain = session?.channel.open(body) // refuses a replayed or altered frame
    const request = plain ? decodeRequest(plain) : undefined
    if (!session || !request) return REFUSED
    // A phone removed on this computer loses its open session at once, not when the session runs out.
    if (!session.claim && !keys.deviceKeyOf(session.deviceId)) {
      sessions.delete(key)
      return REFUSED
    }
    session.used = t
    if (session.claim) {
      // A claim session carries one request: the claim. It is spent whatever the answer.
      sessions.delete(key)
      const isClaim = request.method === "POST" && request.path === "/relay/claim"
      return isClaim ? session.channel.seal(claimRequest(request, { claim: session.claim })) : REFUSED
    }
    // The same rules as the server's guard: a wrong signature is refused, and a request that decides for everyone needs
    // the phone's signature (the lock's proof).
    const verdict = yield* keys.signature(session.deviceId, request.method, request.path, request.headers, request.body)
    if (verdict === "invalid") return session.channel.seal(json(403, { error: "bad_signature" }))
    // Spec 030 (D15): the phone registers its push token for itself; only the session knows which device it is.
    if (request.method === "POST" && request.path === "/relay/push-token") return session.channel.seal(pushTokenRequest(request, session.deviceId))
    // A phone is a member of this computer, not its owner: the admin routes (the rule in server-routes.ts) refuse it,
    // whatever the method, the signature or the body.
    const path = canonicalPath(request.path) // the one path the checks run on (capabilities.ts); a target that can't be read is refused
    if (path === undefined) return session.channel.seal(json(400, { error: "bad_path" }))
    const refused = adminCheck(request.method, path, { role: "member" })
    if (refused) return session.channel.seal(json(403, { error: refused }))
    const readOnly = phoneCheck(request.method, path)
    if (readOnly) return session.channel.seal(json(403, { error: readOnly }))
    const capability = capabilityOf(request.method, path, { body: bodyJson(request.body), deviceId: session.deviceId })
    if (SIGNED_CAPABILITIES.has(capability) && verdict !== "valid") return session.channel.seal(json(403, { error: "signature_required", capability }))
    return session.channel.seal(yield* serveRequest(request))
  })

  // Sockets: a relay channel per phone socket. Its first message is sealed under a session and names the path to open
  // here; the server opens that path on its own loopback and carries messages both ways, each one sealed.
  type Socket = {
    session?: Session
    local?: WebSocket
    signed: boolean
    browser: boolean
    starting: boolean
    early: Uint8Array[]
    waiting: Array<string | Uint8Array<ArrayBuffer>>
    out: (payload: Uint8Array) => void
    done: () => void
  }
  const sockets = new Map<string, Socket>()
  // Bun's WebSocket takes request headers in its options; the DOM typing doesn't declare them.
  const LocalSocket = WebSocket as unknown as new (url: string, options: { headers: Record<string, string> }) => WebSocket

  function endSocket(key: string, notify: boolean): void {
    const sock = sockets.get(key)
    if (!sock) return
    sockets.delete(key)
    sock.local?.close()
    if (notify) sock.done()
  }

  // The first message: sealed under a session, OPEN with the path and the headers. Anything else ends the socket.
  const startSocket = Effect.fnUntraced(function* (key: string, sock: Socket, sealed: Uint8Array) {
    const session = sessions.get(hex(sealed.subarray(1, 1 + 16)))
    const plain = session?.channel.open(sealed)
    const first = plain ? decodeSocket(plain) : undefined
    const open = first?.kind === SocketKind.OPEN ? openOf(first.payload) : undefined
    // A claim session carries its claim and nothing else: its phone has not paired. Nor does a removed phone open one.
    const path = open && canonicalPath(open.path)?.toLowerCase()
    if (!session || session.claim || !keys.deviceKeyOf(session.deviceId) || !open || !path || !SOCKETS.has(path)) {
      endSocket(key, true)
      return
    }
    // The socket is opened as the phone's GET of its path: a wrong signature ends it; a valid one lets it drive.
    const verdict = yield* keys.signature(session.deviceId, "GET", open.path, open.headers, new Uint8Array())
    const needsSignature = SIGNED_CAPABILITIES.has(capabilityOf("GET", path, { upgrade: true })) // a terminal
    if (verdict === "invalid" || (needsSignature && verdict !== "valid") || !sockets.has(key)) {
      endSocket(key, true)
      return
    }
    session.used = now()
    sock.session = session
    sock.signed = verdict === "valid"
    sock.browser = path === BROWSER
    const local = new LocalSocket(`${keys.local.base}${open.path}`, { headers: { ...open.headers, ...keys.local.headers() } })
    local.binaryType = "arraybuffer"
    sock.local = local
    local.addEventListener("open", () => {
      for (const m of sock.waiting) local.send(m)
      sock.waiting = []
    })
    local.addEventListener("message", (e) => {
      if (typeof e.data === "string") {
        const text = sock.browser && !sock.signed ? withoutControl(e.data) : e.data
        sock.out(session.channel.seal(encodeSocket(SocketKind.TEXT, new TextEncoder().encode(text))))
        return
      }
      sock.out(session.channel.seal(encodeSocket(SocketKind.BINARY, new Uint8Array(e.data as ArrayBuffer))))
    })
    local.addEventListener("close", () => endSocket(key, true))
    local.addEventListener("error", () => endSocket(key, true))
  })

  function openSocket(key: string, out: (payload: Uint8Array) => void, done: () => void): void {
    sockets.set(key, { signed: false, browser: false, starting: false, early: [], waiting: [], out, done })
  }

  // A message from the phone's socket. Until the socket has started, its messages wait in order behind the first.
  function socketUp(key: string, sealed: Uint8Array): void {
    const sock = sockets.get(key)
    if (!sock) return
    if (sock.starting) {
      sock.early.push(sealed)
      return
    }
    if (!sock.session) {
      sock.starting = true
      fork(
        startSocket(key, sock, sealed).pipe(
          Effect.andThen(
            Effect.sync(() => {
              const current = sockets.get(key)
              if (!current) return
              current.starting = false
              for (const next of current.early.splice(0)) socketUp(key, next)
            })
          ),
          Effect.catchCause((cause) => Effect.andThen(Effect.logWarning("phone link: a phone's socket didn't open", cause), Effect.sync(() => endSocket(key, true))))
        )
      )
      return
    }
    const plain = sock.session.channel.open(sealed) // refuses a replayed or altered message
    const message = plain ? decodeSocket(plain) : undefined
    if (!message) {
      endSocket(key, true)
      return
    }
    sock.session.used = now()
    if (!sock.signed) {
      if (sock.browser) return // a phone's frames drive the browser only from a socket opened signed: the rest of it watches
      if (decidesForEveryone(message.payload)) {
        endSocket(key, true)
        return
      }
    }
    const body = message.kind === SocketKind.TEXT ? new TextDecoder().decode(message.payload) : new Uint8Array(message.payload)
    if (sock.local?.readyState === WebSocket.OPEN) sock.local.send(body)
    else sock.waiting.push(body)
  }

  // A phone taken back: what it has open ends now, its sessions with it.
  function forgetDevice(deviceId: string): void {
    for (const [key, s] of sessions) if (s.deviceId === deviceId) sessions.delete(key)
    for (const [key, sock] of sockets) if (sock.session?.deviceId === deviceId) endSocket(key, true)
  }

  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      for (const key of [...sockets.keys()]) endSocket(key, true)
    })
  )
  return { answer, sessionCount: () => sessions.size, openSocket, socketUp, socketClosed: (key: string) => endSocket(key, false), forgetDevice }
})
export type Bridge = Effect.Success<ReturnType<typeof createBridge>>

// The outbound connection, for as long as its scope lives. It signs in when the relay asks, answers each request it
// forwards, and reconnects with a growing pause. The relay keeps one connection per server: a newer sign-in replaces this
// one, and the pause still applies, so two copies can't fight in a tight loop.
export const connectRelay = Effect.fnUntraced(function* (url: string, keys: BridgeKeys, shared?: Bridge) {
  const bridge = shared ?? (yield* createBridge(keys)) // a phone's sessions are the same whether it reaches this server by the relay or on the network
  const fork = yield* scopedFork
  let pause = 1000

  const signIn = Effect.fnUntraced(function* (ws: WebSocket, text: string) {
    const message = JSON.parse(text) as { t?: string; nonce?: string; id?: string }
    const { nonce } = message
    if (message.t === "hello" && nonce) {
      const sig = Buffer.from(yield* Effect.promise(() => keys.sign(nonce))).toString("base64url")
      ws.send(JSON.stringify({ t: "auth", jwk: keys.publicJwk, sig }))
    } else if (message.t === "ok") {
      pause = 1000
      yield* Effect.logInfo(`relay: connected as ${keys.serverId.slice(0, 8)}`)
    }
  })

  // One connection, until it closes. The relay ends its phones' sockets when the server's connection goes, so they end here too.
  const connection = Effect.callback<void>((resume) => {
    const ws = new WebSocket(`${url}/register/${keys.serverId}`)
    ws.binaryType = "arraybuffer"
    const phones = new Set<string>()
    const forget = (key: string) => {
      phones.delete(key)
      bridge.socketClosed(key)
    }
    const reply = (id: Uint8Array, payload: Uint8Array) =>
      bridge.answer(payload).pipe(
        Effect.catchCause((cause) => Effect.as(Effect.logWarning("relay: a phone's request failed", cause), REFUSED)),
        Effect.andThen((bytes) => Effect.sync(() => ws.send(frame(id, RESPONSE, bytes))))
      )
    ws.addEventListener("message", (e) => {
      if (typeof e.data === "string") {
        fork(signIn(ws, e.data).pipe(Effect.catchCause((cause) => Effect.andThen(Effect.logWarning("relay: the sign-in failed", cause), Effect.sync(() => ws.close(4400, "bad sign-in"))))))
        return
      }
      const bytes = new Uint8Array(e.data as ArrayBuffer)
      const kind = bytes[ID_BYTES]
      const id = bytes.slice(0, ID_BYTES)
      const key = hex(id)
      const payload = bytes.subarray(ID_BYTES + 1)
      if (kind === REQUEST) fork(reply(id, payload))
      else if (kind === OPEN) {
        phones.add(key)
        bridge.openSocket(key, (out) => ws.send(frame(id, DOWN, out)), () => {
          phones.delete(key)
          ws.send(frame(id, CLOSE))
        })
      } else if (kind === UP) bridge.socketUp(key, payload)
      else if (kind === CLOSE) forget(key)
    })
    ws.addEventListener("close", () => {
      for (const key of [...phones]) forget(key)
      resume(Effect.void)
    })
    return Effect.sync(() => ws.close(1000, "stopped"))
  })
  const wait = Effect.suspend(() => {
    const now = pause
    pause = Math.min(pause * 2, 60_000)
    return Effect.sleep(now)
  })
  yield* Effect.forkScoped(Effect.forever(connection.pipe(Effect.catchCause((cause) => Effect.logWarning("relay: the connection failed", cause)), Effect.andThen(wait))))
})
