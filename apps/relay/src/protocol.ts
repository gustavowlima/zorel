// The relay's frames. Everything a server and the relay exchange is binary: a 16-byte id (a request's or a phone
// channel's), one byte of kind, then the payload. The relay never opens a payload: the phone and the server seal it
// end to end (specs/021-mobile-app/relay.md), so the relay forwards bytes it cannot read.

export const ID_BYTES = 16

// relay → server: REQUEST (a phone's request), OPEN / UP / CLOSE (a phone socket: opened, a message, closed).
// server → relay: RESPONSE (the answer to a REQUEST), DOWN (a message for a phone socket), CLOSE (end it).
// relay → server: NOTICE (specs/051-zorel-cloud, section 4): a minimal "something changed", its payload `{kind, ref}` as JSON.
// A server that doesn't know the kind drops the frame (decodeFrame is undefined for it).
export const Kind = { REQUEST: 0, RESPONSE: 1, OPEN: 2, UP: 3, DOWN: 4, CLOSE: 5, NOTICE: 6 } as const
export type Kind = (typeof Kind)[keyof typeof Kind]
const KINDS = new Set<number>(Object.values(Kind))

// Bytes that own their buffer: what fetch's Response and WebSocket.send take.
export type Bytes = Uint8Array<ArrayBuffer>

export const newId = (): Bytes => crypto.getRandomValues(new Uint8Array(ID_BYTES))
export const keyOf = (id: Uint8Array): string => Buffer.from(id).toString("hex")

export function encodeFrame(id: Uint8Array, kind: Kind, payload: Uint8Array = new Uint8Array()): Bytes {
  const out: Bytes = new Uint8Array(ID_BYTES + 1 + payload.byteLength)
  out.set(id, 0)
  out[ID_BYTES] = kind
  out.set(payload, ID_BYTES + 1)
  return out
}

// A frame off the wire (copied, so the payload owns its buffer); undefined when it's too short or its kind is unknown.
export function decodeFrame(data: ArrayBuffer | Uint8Array): { id: Bytes; key: string; kind: Kind; payload: Bytes } | undefined {
  const bytes: Bytes = data instanceof Uint8Array ? new Uint8Array(data) : new Uint8Array(data)
  if (bytes.byteLength < ID_BYTES + 1 || !KINDS.has(bytes[ID_BYTES]!)) return undefined
  const id = bytes.slice(0, ID_BYTES)
  return { id, key: keyOf(id), kind: bytes[ID_BYTES] as Kind, payload: bytes.subarray(ID_BYTES + 1) }
}
