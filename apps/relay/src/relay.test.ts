import { describe, expect, test } from "bun:test"
import { b64u } from "./auth.ts"
import { decodeFrame, encodeFrame, Kind } from "./protocol.ts"
import { createRelay, LIMITS, type Limits } from "./relay.ts"

const ECDSA = { name: "ECDSA", namedCurve: "P-256" } as const
const SIGN = { name: "ECDSA", hash: "SHA-256" } as const
const enc = (s: string) => new TextEncoder().encode(s)
const dec = (b: Uint8Array) => new TextDecoder().decode(b)
type Frame = NonNullable<ReturnType<typeof decodeFrame>>

// A server's identity, made as devices.ts makes it: a P-256 key, and its fingerprint (SHA-256 of the public key).
async function identity() {
  const pair = await crypto.subtle.generateKey(ECDSA, true, ["sign", "verify"])
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey)
  const fingerprint = b64u(await crypto.subtle.digest("SHA-256", await crypto.subtle.exportKey("spki", pair.publicKey)))
  const sign = async (text: string) => b64u(await crypto.subtle.sign(SIGN, pair.privateKey, enc(text)))
  return { jwk, fingerprint, sign }
}

// A relay on a free port; `lines` collects what it writes to its log.
function start(limits: Limits = LIMITS) {
  const lines: string[] = []
  const relay = createRelay(limits, (line) => lines.push(line))
  const srv = Bun.serve({ port: 0, fetch: relay.fetch, websocket: relay.websocket })
  return { base: `http://127.0.0.1:${srv.port}`, ws: `ws://127.0.0.1:${srv.port}`, lines, stop: () => srv.stop(true) }
}

// A server as the desktop runs it: it connects, signs the nonce, then gets each frame the relay sends.
async function connectServer(ws: string, who: Awaited<ReturnType<typeof identity>>, onFrame: (frame: Frame, sock: WebSocket) => void = () => {}) {
  const sock = new WebSocket(`${ws}/register`)
  sock.binaryType = "arraybuffer"
  const id = await new Promise<string>((resolve, reject) => {
    sock.addEventListener("message", async (e) => {
      if (typeof e.data === "string") {
        const m = JSON.parse(e.data)
        if (m.t === "hello") sock.send(JSON.stringify({ t: "auth", jwk: who.jwk, sig: await who.sign(m.nonce) }))
        if (m.t === "ok") resolve(m.id)
        return
      }
      const frame = decodeFrame(e.data)
      if (frame) onFrame(frame, sock)
    })
    sock.addEventListener("close", (e) => reject(new Error(`closed ${e.code}`)))
  })
  return { sock, id }
}

const closed = (sock: WebSocket) => new Promise<CloseEvent>((resolve) => sock.addEventListener("close", resolve))

describe("the relay", () => {
  test("a server that signs the nonce is registered under its fingerprint", async () => {
    const r = start()
    try {
      const who = await identity()
      const { sock, id } = await connectServer(r.ws, who)
      expect(id).toBe(who.fingerprint)
      sock.close()
    } finally {
      r.stop()
    }
  })

  test("a connection that can't sign the nonce is closed", async () => {
    const r = start()
    try {
      const real = await identity()
      const other = await identity()
      const sock = new WebSocket(`${r.ws}/register`)
      const done = closed(sock)
      sock.addEventListener("message", async (e) => {
        const m = JSON.parse(e.data as string)
        sock.send(JSON.stringify({ t: "auth", jwk: real.jwk, sig: await other.sign(m.nonce) }))
      })
      expect((await done).code).toBe(4401)
    } finally {
      r.stop()
    }
  })

  test("a phone's request reaches the server and its answer comes back; the relay logs no payload", async () => {
    const r = start()
    try {
      const secret = "payload-marker-7731"
      const { sock, id } = await connectServer(r.ws, await identity(), (frame, s) => {
        if (frame.kind === Kind.REQUEST) s.send(encodeFrame(frame.id, Kind.RESPONSE, enc(`answer:${dec(frame.payload)}`)))
      })
      const res = await fetch(`${r.base}/s/${id}/msg`, { method: "POST", body: enc(secret) })
      expect(res.status).toBe(200)
      expect(dec(new Uint8Array(await res.arrayBuffer()))).toBe(`answer:${secret}`)
      const logged = r.lines.join("\n")
      expect(logged).not.toContain(secret)
      expect(logged).not.toContain(Buffer.from(secret).toString("base64"))
      sock.close()
    } finally {
      r.stop()
    }
  })

  test("a server that isn't connected gives 503", async () => {
    const r = start()
    try {
      const res = await fetch(`${r.base}/s/unknown-id/msg`, { method: "POST", body: enc("x") })
      expect(res.status).toBe(503)
    } finally {
      r.stop()
    }
  })

  test("a server that doesn't answer in time gives 504", async () => {
    const r = start({ ...LIMITS, requestTimeoutMs: 50 })
    try {
      const { sock, id } = await connectServer(r.ws, await identity())
      const res = await fetch(`${r.base}/s/${id}/msg`, { method: "POST", body: enc("x") })
      expect(res.status).toBe(504)
      sock.close()
    } finally {
      r.stop()
    }
  })

  test("a request body over the cap gives 413", async () => {
    const r = start({ ...LIMITS, maxBody: 16 })
    try {
      const { sock, id } = await connectServer(r.ws, await identity())
      const res = await fetch(`${r.base}/s/${id}/msg`, { method: "POST", body: enc("x".repeat(32)) })
      expect(res.status).toBe(413)
      sock.close()
    } finally {
      r.stop()
    }
  })

  test("a server that leaves while a request waits gives that request a 503", async () => {
    const r = start()
    try {
      let arrived!: () => void
      const got = new Promise<void>((resolve) => (arrived = resolve))
      const { sock, id } = await connectServer(r.ws, await identity(), (frame) => {
        if (frame.kind === Kind.REQUEST) arrived()
      })
      const pending = fetch(`${r.base}/s/${id}/msg`, { method: "POST", body: enc("x") })
      await got
      sock.close()
      expect((await pending).status).toBe(503)
    } finally {
      r.stop()
    }
  })

  test("a second connection under the same key replaces the first", async () => {
    const r = start()
    try {
      const who = await identity()
      const first = await connectServer(r.ws, who)
      const firstClosed = closed(first.sock)
      const second = await connectServer(r.ws, who)
      expect((await firstClosed).code).toBe(4000)
      expect(second.id).toBe(first.id)
      second.sock.close()
    } finally {
      r.stop()
    }
  })

  test("an address that sends too many requests gets 429", async () => {
    const r = start({ ...LIMITS, perMinute: 2 })
    try {
      const statuses: number[] = []
      for (let i = 0; i < 3; i++) statuses.push((await fetch(`${r.base}/s/nobody/msg`, { method: "POST", body: enc("x") })).status)
      expect(statuses).toEqual([503, 503, 429])
    } finally {
      r.stop()
    }
  })

  test("a phone socket's messages reach the server, and the server's messages reach the phone", async () => {
    const r = start()
    try {
      const seen: Frame[] = []
      const { sock, id } = await connectServer(r.ws, await identity(), (frame, s) => {
        seen.push(frame)
        if (frame.kind === Kind.UP) s.send(encodeFrame(frame.id, Kind.DOWN, enc(`down:${dec(frame.payload)}`)))
      })
      const phone = new WebSocket(`${r.ws}/s/${id}/ws`)
      phone.binaryType = "arraybuffer"
      const reply = new Promise<string>((resolve) => phone.addEventListener("message", (e) => resolve(dec(new Uint8Array(e.data as ArrayBuffer)))))
      await new Promise<void>((resolve) => phone.addEventListener("open", () => resolve()))
      phone.send(enc("hi"))
      expect(await reply).toBe("down:hi")
      expect(seen.map((f) => f.kind)).toEqual([Kind.OPEN, Kind.UP])
      phone.close()
      sock.close()
    } finally {
      r.stop()
    }
  })

  test("a phone socket message over the cap closes the socket", async () => {
    const r = start({ ...LIMITS, maxMessage: 8 })
    try {
      const { sock, id } = await connectServer(r.ws, await identity())
      const phone = new WebSocket(`${r.ws}/s/${id}/ws`)
      phone.binaryType = "arraybuffer"
      const done = closed(phone)
      await new Promise<void>((resolve) => phone.addEventListener("open", () => resolve()))
      phone.send(enc("this message is longer than eight bytes"))
      expect((await done).code).toBe(1009)
      sock.close()
    } finally {
      r.stop()
    }
  })
})
