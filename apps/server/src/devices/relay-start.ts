// The desktop's end of the phone link (specs/021-mobile-app/relay.md). One bridge answers the phones; the desktop serves its
// sealed endpoints on a port of this computer's network (a phone on the same Wi-Fi reaches them directly), and, when a
// relay address is set, keeps an outbound connection to the relay too. The invite is made here: the address, the
// server's fingerprint and a one-time pairing code, as a zorel://pair link the phone opens or scans. All of it lives in its
// scope: the port, the relay connection and the database close with the server.
import { Database } from "bun:sqlite"
import { Console, Context, Effect, Exit, Fiber, Layer, Scope } from "effect"
import { networkInterfaces } from "node:os"
import { SERVER_KEY, requestSignatures, serverIdentity } from "./devices"
import { type BridgeKeys, connectRelay, createBridge } from "./relay-bridge"
import { pairingOffer } from "./pairing"
import { claimPhone, deviceKeys, listPhones, phoneCode, revokePhone } from "./relay-devices"
import { Store } from "#server/db"
import { scopedFork } from "#server/lib/scoped-run"
import { fileVault } from "#server/secrets"

const MAX_BODY = 24 * 1024 * 1024 // a request (an attachment is up to 20 MB, plus the seal)
const MAX_MESSAGE = 8 * 1024 * 1024 // a socket message

export type PhoneLinkStart = {
  readonly dbPath: string
  readonly dataDir: string
  readonly serveLocal: BridgeKeys["serve"] // the request, run through this server's own app
  readonly localBase: string // this server's loopback, for sockets: ws://127.0.0.1:<port>
  readonly localHeaders: () => Record<string, string> // the session secret for it
  readonly port: number // the port on this computer's network (0 picks one)
  readonly relayUrl?: string | undefined
}

const isPrivate = (ip: string) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip)

// This computer's address on its local network: the first private IPv4 address that isn't loopback.
export function lanAddress(): string | undefined {
  for (const list of Object.values(networkInterfaces())) {
    for (const a of list ?? []) if (String(a.family) === "IPv4" && !a.internal && isPrivate(a.address)) return a.address
  }
  return undefined
}

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")
const sealedReply = (bytes: Uint8Array) => new Response(new Uint8Array(bytes), { headers: { "content-type": "application/octet-stream", "cache-control": "no-store" } })

export const startPhoneLink = Effect.fnUntraced(function* (o: PhoneLinkStart) {
  const db = yield* Effect.acquireRelease(Effect.sync(() => new Database(o.dbPath)), (d) => Effect.sync(() => d.close()))
  db.exec("PRAGMA busy_timeout = 5000") // the app holds its own connection to the same file
  const vault = fileVault(o.dataDir)
  const identity = yield* serverIdentity(vault.get(SERVER_KEY), (jwk) => vault.set(SERVER_KEY, jwk))
  const { x, y } = identity.publicJwk
  if (!x || !y) return yield* Effect.die(new Error("the server's identity key has no public point"))
  const publicJwk: JsonWebKey = { kty: "EC", crv: "P-256", x, y }
  const signatures = requestSignatures(db)
  const keys: BridgeKeys = {
    serverId: identity.fingerprint,
    publicPoint: Uint8Array.from([4, ...Buffer.from(x, "base64url"), ...Buffer.from(y, "base64url")]),
    publicJwk,
    sign: async (text) => Buffer.from(await Effect.runPromise(identity.sign(text)), "base64url"),
    deviceKeyOf: deviceKeys(db),
    claim: (c) => claimPhone(db, c),
    seen: (id) => {
      db.query("UPDATE devices SET used_at = ? WHERE id = ?").run(Date.now(), id)
    },
    pushToken: (id, token) => {
      db.query("UPDATE devices SET push_token = ? WHERE id = ? AND state = 'active'").run(token, id)
    },
    signature: signatures,
    serve: o.serveLocal,
    local: { base: o.localBase, headers: o.localHeaders }
  }
  const bridge = yield* createBridge(keys)
  const fork = yield* scopedFork
  const path = `/s/${identity.fingerprint}`

  // The sealed endpoints, on this computer's network. Nothing else is served here.
  const answered = Effect.fnUntraced(function* (req: Request) {
    const body = new Uint8Array(yield* Effect.promise(() => req.arrayBuffer()))
    return body.byteLength > MAX_BODY ? new Response("too large", { status: 413 }) : sealedReply(yield* bridge.answer(body))
  }, Effect.catchCause((cause) => Effect.as(Effect.logWarning("phone link: a phone's request failed", cause), new Response("failed", { status: 500 }))))
  const serve = () => Bun.serve<{ key: string }>({
    port: o.port,
    hostname: "0.0.0.0",
    fetch(req, srv) {
      const url = new URL(req.url)
      if (url.pathname === `${path}/ws`) return srv.upgrade(req, { data: { key: "" } }) ? undefined : new Response("upgrade required", { status: 426 })
      if (url.pathname !== `${path}/msg` || req.method !== "POST") return new Response("not found", { status: 404 })
      if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) return new Response("too large", { status: 413 })
      return Effect.runPromise(Fiber.join(fork(answered(req)))) // Bun waits for a promise; the work goes on if the phone leaves
    },
    websocket: {
      maxPayloadLength: MAX_MESSAGE,
      open(ws) {
        ws.data.key = hex(crypto.getRandomValues(new Uint8Array(16)))
        bridge.openSocket(
          ws.data.key,
          (out) => ws.send(out),
          () => ws.close(1000, "closed by the server")
        )
      },
      message(ws, raw) {
        if (typeof raw === "string") ws.close(1003, "binary only")
        else bridge.socketUp(ws.data.key, new Uint8Array(raw))
      },
      close(ws) {
        bridge.socketClosed(ws.data.key)
      }
    }
  })

  const lan = yield* Effect.acquireRelease(Effect.sync(serve), (s) => Effect.promise(() => s.stop(true)))

  if (o.relayUrl) yield* connectRelay(o.relayUrl, keys, bridge)
  const address = lanAddress()
  const at = (host: string) => `http://${host}:${lan.port}${path}`

  return {
    serverId: identity.fingerprint,
    publicJwk,
    port: lan.port,
    // The invite: where a phone on this network reaches the desktop, the one-time code, and the fingerprint it checks.
    invite(host = address ?? "127.0.0.1") {
      const url = at(host)
      const { code, expiresAt } = phoneCode(db)
      return { url, code, expiresAt, link: `zorel://pair?url=${encodeURIComponent(url)}&code=${encodeURIComponent(code)}&fp=${encodeURIComponent(identity.fingerprint)}` }
    },
    // What Settings › Phone draws: a new code with its QR and link for this computer's network address. Undefined when
    // the computer has none: a phone can't reach a loopback address, so there is nothing to show.
    pairing(name?: string) {
      if (!address) return undefined
      return pairingOffer(phoneCode(db, name), { url: at(address), fp: identity.fingerprint })
    },
    // The phones Settings › Phone lists: those not taken back (as the team's devices list keeps them).
    phones: () => listPhones(db).filter((p) => p.state !== "revoked"),
    revoke: (id: string) => {
      const revoked = revokePhone(db, id).changes > 0
      if (revoked) bridge.forgetDevice(id)
      return revoked
    }
  }
})

/** The running phone link: what Settings › Phone asks for (phone-routes.ts). */
export type PhoneLink = Effect.Success<ReturnType<typeof startPhoneLink>>

/** This server's phone link, when it has one: not in server mode, nor with ZOREL_PHONE=off, nor when it couldn't start. */
export class Phones extends Context.Service<Phones, { readonly link: PhoneLink | undefined }>()("Phones") {
  static readonly off = Layer.succeed(Phones, { link: undefined })

  /** Needs the store only for its migrations: the pairing codes live in its tables. A failure is logged and the server goes on without. */
  static readonly layer = (o: PhoneLinkStart) =>
    Layer.effect(
      Phones,
      Effect.gen(function* () {
        yield* Store
        const scope = yield* Scope.fork(yield* Effect.scope)
        return yield* startPhoneLink(o).pipe(
          // Printed as it is, for the person at this computer: the link is for their phone.
          Effect.tap((link) => Effect.suspend(() => Console.info(`Zorel: to pair a phone on this network, open this link on it (the code works once, for 10 minutes):\n${link.invite().link}`)).pipe(Effect.ignoreCause({ log: "Error" }))),
          Effect.map((link) => ({ link })),
          Scope.provide(scope),
          Effect.catchCause((cause) => Effect.logError("phone link not started", cause).pipe(Effect.andThen(Scope.close(scope, Exit.void)), Effect.as({ link: undefined })))
        )
      })
    )
}
