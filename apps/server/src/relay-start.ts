// The desktop's end of the phone link (specs/021-mobile-app/relay.md). One bridge answers the phones; the desktop serves its
// sealed endpoints on a port of this computer's network (a phone on the same Wi-Fi reaches them directly), and, when a
// relay address is set, keeps an outbound connection to the relay too. The invite is made here: the address, the
// server's fingerprint and a one-time pairing code, as a zorel://pair link the phone opens or scans.
import { Database } from "bun:sqlite"
import { Effect } from "effect"
import { networkInterfaces } from "node:os"
import { SERVER_KEY, requestSignatures, serverIdentity } from "./devices.ts"
import { type BridgeKeys, connectRelay, createBridge } from "./relay-bridge.ts"
import { pairingOffer } from "./pairing.ts"
import { claimPhone, deviceKeys, listPhones, phoneCode, revokePhone } from "./relay-devices.ts"
import { fileVault } from "./secrets.ts"

const MAX_BODY = 24 * 1024 * 1024 // a request (an attachment is up to 20 MB, plus the seal)
const MAX_MESSAGE = 8 * 1024 * 1024 // a socket message

export type PhoneLinkStart = {
  readonly dbPath: string
  readonly dataDir: string
  readonly serveLocal: (request: Request) => Promise<Response> // the request, run through this server's own app
  readonly localBase: string // this server's loopback, for sockets: ws://127.0.0.1:<port>
  readonly localHeaders: () => Record<string, string> // the session secret for it
  readonly port: number // the port on this computer's network (0 picks one)
  readonly relayUrl?: string | undefined
  readonly log?: (line: string) => void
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

export async function startPhoneLink(o: PhoneLinkStart) {
  const db = new Database(o.dbPath)
  db.exec("PRAGMA busy_timeout = 5000") // the app holds its own connection to the same file
  const vault = fileVault(o.dataDir)
  const identity = await Effect.runPromise(serverIdentity(vault.get(SERVER_KEY), (jwk) => vault.set(SERVER_KEY, jwk)))
  const { x, y } = identity.publicJwk
  if (!x || !y) throw new Error("the server's identity key has no public point")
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
    signature: (...request) => Effect.runPromise(signatures(...request)),
    serve: o.serveLocal,
    local: { base: o.localBase, headers: o.localHeaders }
  }
  const bridge = createBridge(keys)
  const path = `/s/${identity.fingerprint}`

  // The sealed endpoints, on this computer's network. Nothing else is served here.
  const lan = Bun.serve<{ key: string }>({
    port: o.port,
    hostname: "0.0.0.0",
    async fetch(req, srv) {
      const url = new URL(req.url)
      if (url.pathname === `${path}/ws`) return srv.upgrade(req, { data: { key: "" } }) ? undefined : new Response("upgrade required", { status: 426 })
      if (url.pathname !== `${path}/msg` || req.method !== "POST") return new Response("not found", { status: 404 })
      if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) return new Response("too large", { status: 413 })
      const body = new Uint8Array(await req.arrayBuffer())
      if (body.byteLength > MAX_BODY) return new Response("too large", { status: 413 })
      return sealedReply(await bridge.answer(body))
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

  const log = o.log ?? ((line: string) => console.info(line))
  const relay = o.relayUrl ? connectRelay(o.relayUrl, keys, log, bridge) : undefined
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
    },
    stop() {
      relay?.stop()
      lan.stop(true)
      db.close()
    }
  }
}

/** The running phone link: what Settings › Phone asks for (phone-routes.ts). */
export type PhoneLink = Awaited<ReturnType<typeof startPhoneLink>>
