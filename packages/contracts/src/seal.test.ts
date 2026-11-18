import { describe, expect, test } from "bun:test"
import { p256 } from "@noble/curves/nist.js"
import { acceptClaim, acceptHandshake, fingerprintOfPoint, startClaim, startHandshake } from "./seal.ts"

const enc = new TextEncoder()
const dec = new TextDecoder()
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("")

// A paired device (its key is the one the server stored) and a server: its identity key, and the fingerprint the invite
// carries for it.
function parties(serverSecret = p256.utils.randomSecretKey()) {
  const deviceSecret = p256.utils.randomSecretKey()
  const publicPoint = p256.getPublicKey(serverSecret, false)
  return {
    deviceSecret,
    publicPoint,
    serverId: fingerprintOfPoint(publicPoint),
    sign: async (text: string) => p256.sign(enc.encode(text), serverSecret),
    deviceKeyOf: (id: string) => (id === "device-1" ? p256.getPublicKey(deviceSecret, false) : undefined)
  }
}

const serverSide = (p: ReturnType<typeof parties>) => ({ serverId: p.serverId, publicPoint: p.publicPoint, sign: p.sign, deviceKeyOf: p.deviceKeyOf })

// Both ends of one handshake: the phone's channel and the server's channel.
async function connect(p = parties()) {
  const hs = startHandshake({ deviceId: "device-1", deviceSecret: p.deviceSecret, serverId: p.serverId })
  const served = await acceptHandshake(hs.bytes, serverSide(p))
  const phone = served ? hs.finish(served.reply) : undefined
  if (!served || !phone) throw new Error("the handshake should have completed")
  return { phone, server: served.channel }
}

describe("sealing between a phone and a server", () => {
  test("both sides agree on the session, and each direction opens", async () => {
    const { phone, server } = await connect()
    expect(phone.id).toBe(server.id)
    expect(dec.decode(server.open(phone.seal(enc.encode("ping"))))).toBe("ping")
    expect(dec.decode(phone.open(server.seal(enc.encode("pong"))))).toBe("pong")
  })

  test("the frame on the wire carries no plaintext", async () => {
    const { phone } = await connect()
    const marker = "secret-marker-4242"
    expect(hex(phone.seal(enc.encode(marker)))).not.toContain(hex(enc.encode(marker)))
  })

  test("a replayed frame is refused", async () => {
    const { phone, server } = await connect()
    const frame = phone.seal(enc.encode("once"))
    expect(dec.decode(server.open(frame))).toBe("once")
    expect(server.open(frame)).toBeUndefined()
  })

  test("an altered frame is refused", async () => {
    const { phone, server } = await connect()
    const frame = phone.seal(enc.encode("intact"))
    frame[frame.length - 1]! ^= 1
    expect(server.open(frame)).toBeUndefined()
  })

  test("an older frame arriving after a newer one is refused", async () => {
    const { phone, server } = await connect()
    const first = phone.seal(enc.encode("first"))
    const second = phone.seal(enc.encode("second"))
    expect(dec.decode(server.open(second))).toBe("second")
    expect(server.open(first)).toBeUndefined()
  })

  test("the phone refuses a reply whose identity is not the one its fingerprint names", async () => {
    const real = parties()
    const impostor = parties()
    const hs = startHandshake({ deviceId: "device-1", deviceSecret: real.deviceSecret, serverId: real.serverId })
    const served = await acceptHandshake(hs.bytes, { serverId: real.serverId, publicPoint: impostor.publicPoint, sign: impostor.sign, deviceKeyOf: real.deviceKeyOf })
    expect(served).toBeDefined()
    expect(hs.finish(served!.reply)).toBeUndefined()
  })

  test("the phone refuses a reply signed by a key other than the identity it names", async () => {
    const real = parties()
    const impostor = parties()
    const hs = startHandshake({ deviceId: "device-1", deviceSecret: real.deviceSecret, serverId: real.serverId })
    const served = await acceptHandshake(hs.bytes, { serverId: real.serverId, publicPoint: real.publicPoint, sign: impostor.sign, deviceKeyOf: real.deviceKeyOf })
    expect(hs.finish(served!.reply)).toBeUndefined()
  })

  test("the server refuses a hello signed by a device it doesn't know", async () => {
    const p = parties()
    const stranger = p256.utils.randomSecretKey()
    const hs = startHandshake({ deviceId: "device-1", deviceSecret: stranger, serverId: p.serverId })
    expect(await acceptHandshake(hs.bytes, serverSide(p))).toBeUndefined()
  })

  test("a hello made for another server is refused", async () => {
    const p = parties()
    const hs = startHandshake({ deviceId: "device-1", deviceSecret: p.deviceSecret, serverId: "some-other-server" })
    expect(await acceptHandshake(hs.bytes, serverSide(p))).toBeUndefined()
  })
})

describe("a new device's claim", () => {
  test("the new key is stored with the claim, and its session seals both ways", async () => {
    const p = parties()
    const newKey = p256.utils.randomSecretKey()
    const hs = startClaim({ deviceId: "phone-new", deviceSecret: newKey, serverId: p.serverId })
    const served = await acceptClaim(hs.bytes, serverSide(p))
    expect(served?.deviceId).toBe("phone-new")
    expect(served?.publicKey).toEqual(p256.getPublicKey(newKey, false))
    const phone = hs.finish(served!.reply)!
    expect(dec.decode(served!.channel.open(phone.seal(enc.encode("claimed")))!)).toBe("claimed")
  })

  test("a claim whose signature was altered is refused", async () => {
    const p = parties()
    const hs = startClaim({ deviceId: "phone-new", deviceSecret: p256.utils.randomSecretKey(), serverId: p.serverId })
    const tampered = hs.bytes.slice()
    tampered[tampered.length - 1]! ^= 1
    expect(await acceptClaim(tampered, serverSide(p))).toBeUndefined()
  })
})
