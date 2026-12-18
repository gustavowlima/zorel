// Sealing between a phone and a server, carried over the relay (specs/021-mobile-app/relay.md). The phone proves it is a
// paired device: its device key signs the hello, which names the server. The server proves it is the server the invite
// names: its reply carries its identity key, which the phone checks against the fingerprint it was given, and that key
// signs the reply. Both sides then derive one key per direction from an ephemeral P-256 exchange. Each frame is
// ChaCha20-Poly1305 with a counter in its header and its nonce: a replayed, reordered or altered frame is refused. The
// relay sees only these bytes.
import { chacha20poly1305 } from "@noble/ciphers/chacha.js"
import { p256 } from "@noble/curves/nist.js"
import { hkdf } from "@noble/hashes/hkdf.js"
import { sha256 } from "@noble/hashes/sha2.js"
import { Base64Url } from "effect/encoding"

const HELLO = 0x01
const REPLY = 0x02
const SEALED = 0x03
const CLAIM = 0x04 // a new device's first hello: it carries the new public key, which the server has not seen yet
const SID = 16 // session id bytes
const POINT = 65 // an uncompressed P-256 point
const SIG = 64 // a compact P-256 signature
const HEADER = 1 + SID + 8 // tag, session id, counter
const TAG = 16
const enc = new TextEncoder()
const dec = new TextDecoder()
// The DER header of a P-256 SubjectPublicKeyInfo: a fingerprint is SHA-256 of that header and the point (devices.ts).
const SPKI_P256 = Uint8Array.from([0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01, 0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07, 0x03, 0x42, 0x00])

export type Channel = {
  readonly id: string // the session id, hex
  seal(plain: Uint8Array): Uint8Array
  open(frame: Uint8Array): Uint8Array | undefined // undefined: not this session's, altered, replayed or out of order
}

export type PhoneSide = { readonly deviceId: string; readonly deviceSecret: Uint8Array; readonly serverId: string }
export type ServerSide = {
  readonly serverId: string
  readonly publicPoint: Uint8Array // the server's identity key, as the reply carries it
  readonly sign: (text: string) => Promise<Uint8Array>
  readonly deviceKeyOf: (deviceId: string) => Uint8Array | undefined
}

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("")
const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

// The fingerprint of a server's identity key, as devices.ts makes it and the invite carries it.
export const fingerprintOfPoint = (point: Uint8Array): string => Base64Url.encode(sha256(concat(SPKI_P256, point)))

// What each side signs: the server it means and both ephemeral keys, so nothing can be moved to another session.
const helloText = (serverId: string, deviceId: string, ephemeral: Uint8Array) => `zorel-hello|${serverId}|${deviceId}|${hex(ephemeral)}`
const claimText = (serverId: string, deviceId: string, ephemeral: Uint8Array, publicKey: Uint8Array) =>
  `zorel-claim|${serverId}|${deviceId}|${hex(ephemeral)}|${hex(publicKey)}`
const replyText = (serverId: string, ephemeral: Uint8Array, theirs: Uint8Array) => `zorel-reply|${serverId}|${hex(ephemeral)}|${hex(theirs)}`

const counterBytes = (counter: number) => {
  const out = new Uint8Array(8)
  const v = new DataView(out.buffer)
  v.setUint32(0, Math.floor(counter / 2 ** 32))
  v.setUint32(4, counter >>> 0)
  return out
}
const nonceOf = (counter: number) => concat(new Uint8Array(4), counterBytes(counter))
const headerOf = (id: Uint8Array, counter: number) => concat(Uint8Array.of(SEALED), id, counterBytes(counter))
const counterOf = (header: Uint8Array) => {
  const v = new DataView(header.buffer, header.byteOffset, header.byteLength)
  return v.getUint32(1 + SID) * 2 ** 32 + v.getUint32(1 + SID + 4)
}

// One key per direction, salted with the whole handshake (so the session id is bound to both hellos and replies).
function channelOf(shared: Uint8Array, transcript: Uint8Array, side: "phone" | "server"): Channel {
  const id = sha256(transcript).slice(0, SID)
  const okm = hkdf(sha256, shared, sha256(transcript), enc.encode("zorel relay v1"), 64)
  const up = okm.slice(0, 32) // phone to server
  const down = okm.slice(32) // server to phone
  const [sendKey, recvKey] = side === "phone" ? [up, down] : [down, up]
  const channelId = hex(id)
  let sent = 0
  let lastOpened = -1
  return {
    id: channelId,
    seal(plain) {
      const header = headerOf(id, sent)
      const sealed = chacha20poly1305(sendKey, nonceOf(sent), header).encrypt(plain)
      sent++
      return concat(header, sealed)
    },
    open(frame) {
      if (frame.length < HEADER + TAG || frame[0] !== SEALED || hex(frame.subarray(1, 1 + SID)) !== channelId) return undefined
      const header = frame.subarray(0, HEADER)
      const counter = counterOf(header)
      if (counter <= lastOpened) return undefined
      try {
        const plain = chacha20poly1305(recvKey, nonceOf(counter), header).decrypt(frame.subarray(HEADER))
        lastOpened = counter
        return plain
      } catch {
        return undefined
      }
    }
  }
}

// The server's reply: its answer key, its identity key (which must be the one the phone's fingerprint names), and its
// signature with that identity over both ephemeral keys. undefined when any of that is wrong.
function verifyReply(reply: Uint8Array, serverId: string, ephemeral: Uint8Array): { theirs: Uint8Array } | undefined {
  if (reply.length !== 1 + 2 * POINT + SIG || reply[0] !== REPLY) return undefined
  const theirs = reply.subarray(1, 1 + POINT)
  const identity = reply.subarray(1 + POINT, 1 + 2 * POINT)
  const signature = reply.subarray(1 + 2 * POINT)
  if (fingerprintOfPoint(identity) !== serverId) return undefined
  if (!p256.verify(signature, enc.encode(replyText(serverId, ephemeral, theirs)), identity, { lowS: false })) return undefined
  return { theirs }
}

// The server's answer to a hello or a claim: its ephemeral key, its identity key and its signature over both ephemerals.
async function answerWith(me: Pick<ServerSide, "serverId" | "publicPoint" | "sign">, ephemeral: Uint8Array) {
  const secret = p256.utils.randomSecretKey()
  const theirs = p256.getPublicKey(secret, false)
  const signature = await me.sign(replyText(me.serverId, ephemeral, theirs))
  return { secret, reply: concat(Uint8Array.of(REPLY), theirs, me.publicPoint, signature) }
}

// The phone's first message: its device key signs the server it means and its ephemeral key. `finish` takes the
// server's reply and returns the session, or undefined when the reply isn't the named server's.
export function startHandshake(me: PhoneSide) {
  const secret = p256.utils.randomSecretKey()
  const ephemeral = p256.getPublicKey(secret, false)
  const deviceId = enc.encode(me.deviceId)
  const sig = p256.sign(enc.encode(helloText(me.serverId, me.deviceId, ephemeral)), me.deviceSecret)
  const bytes = concat(Uint8Array.of(HELLO, deviceId.length), deviceId, ephemeral, sig)
  return {
    bytes,
    finish(reply: Uint8Array): Channel | undefined {
      try {
        const verified = verifyReply(reply, me.serverId, ephemeral)
        return verified ? channelOf(p256.getSharedSecret(secret, verified.theirs).slice(1), concat(bytes, reply), "phone") : undefined
      } catch {
        return undefined
      }
    }
  }
}

// The server's side: checks the hello is signed by a device it knows and names this server, then answers with its own
// ephemeral key, its identity key and a signature. undefined when any of that fails.
export async function acceptHandshake(hello: Uint8Array, me: ServerSide): Promise<{ deviceId: string; reply: Uint8Array; channel: Channel } | undefined> {
  try {
    if (hello[0] !== HELLO) return undefined
    const idEnd = 2 + (hello[1] ?? 0)
    if (hello.length !== idEnd + POINT + SIG) return undefined
    const deviceId = dec.decode(hello.subarray(2, idEnd))
    const ephemeral = hello.subarray(idEnd, idEnd + POINT)
    const deviceKey = me.deviceKeyOf(deviceId)
    if (!deviceKey || !p256.verify(hello.subarray(idEnd + POINT), enc.encode(helloText(me.serverId, deviceId, ephemeral)), deviceKey)) return undefined
    const { secret, reply } = await answerWith(me, ephemeral)
    return { deviceId, reply, channel: channelOf(p256.getSharedSecret(secret, ephemeral).slice(1), concat(hello, reply), "server") }
  } catch {
    return undefined
  }
}

// A new device's hello: it proves it holds the key it is pairing with (the server stores that key only after the claim
// succeeds). The claim itself, with the pairing code, is the first request sealed inside this session.
export function startClaim(me: { readonly deviceId: string; readonly deviceSecret: Uint8Array; readonly serverId: string }) {
  const secret = p256.utils.randomSecretKey()
  const ephemeral = p256.getPublicKey(secret, false)
  const publicKey = p256.getPublicKey(me.deviceSecret, false)
  const deviceId = enc.encode(me.deviceId)
  const sig = p256.sign(enc.encode(claimText(me.serverId, me.deviceId, ephemeral, publicKey)), me.deviceSecret)
  const bytes = concat(Uint8Array.of(CLAIM, deviceId.length), deviceId, ephemeral, publicKey, sig)
  return {
    bytes,
    finish(reply: Uint8Array): Channel | undefined {
      try {
        const verified = verifyReply(reply, me.serverId, ephemeral)
        return verified ? channelOf(p256.getSharedSecret(secret, verified.theirs).slice(1), concat(bytes, reply), "phone") : undefined
      } catch {
        return undefined
      }
    }
  }
}

// The server's side of a claim: the new key must have signed the hello (proof of possession). It returns the new key,
// which the caller stores only when the pairing code checks out.
export async function acceptClaim(
  hello: Uint8Array,
  me: Pick<ServerSide, "serverId" | "publicPoint" | "sign">
): Promise<{ deviceId: string; publicKey: Uint8Array; reply: Uint8Array; channel: Channel } | undefined> {
  try {
    if (hello[0] !== CLAIM) return undefined
    const idEnd = 2 + (hello[1] ?? 0)
    if (hello.length !== idEnd + 2 * POINT + SIG) return undefined
    const deviceId = dec.decode(hello.subarray(2, idEnd))
    const ephemeral = hello.subarray(idEnd, idEnd + POINT)
    const publicKey = hello.subarray(idEnd + POINT, idEnd + 2 * POINT)
    if (!p256.verify(hello.subarray(idEnd + 2 * POINT), enc.encode(claimText(me.serverId, deviceId, ephemeral, publicKey)), publicKey)) return undefined
    const { secret, reply } = await answerWith(me, ephemeral)
    return { deviceId, publicKey: publicKey.slice(), reply, channel: channelOf(p256.getSharedSecret(secret, ephemeral).slice(1), concat(hello, reply), "server") }
  } catch {
    return undefined
  }
}
