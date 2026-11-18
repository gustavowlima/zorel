// The request and the answer a phone sends through the relay, inside the sealing (specs/021-mobile-app/relay.md). The
// relay never reads these bytes: the phone seals a request, the server opens it, runs it through its own app, and seals
// the answer the same way. Layout: u32 head length, the head as JSON, then the body.

const enc = new TextEncoder()
const dec = new TextDecoder()

export type RelayRequest = { readonly method: string; readonly path: string; readonly headers: Readonly<Record<string, string>>; readonly body: Uint8Array }
export type RelayResponse = { readonly status: number; readonly headers: Readonly<Record<string, string>>; readonly body: Uint8Array }

const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

const pack = (head: object, body: Uint8Array): Uint8Array => {
  const json = enc.encode(JSON.stringify(head))
  const length = new Uint8Array(4)
  new DataView(length.buffer).setUint32(0, json.length)
  return concat(length, json, body)
}

// The head and the body, or undefined when the bytes are not a complete envelope.
const unpack = (bytes: Uint8Array): { head: Record<string, unknown>; body: Uint8Array } | undefined => {
  if (bytes.length < 4) return undefined
  const n = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0)
  if (bytes.length < 4 + n) return undefined
  try {
    const head: unknown = JSON.parse(dec.decode(bytes.subarray(4, 4 + n)))
    return typeof head === "object" && head !== null ? { head: head as Record<string, unknown>, body: bytes.subarray(4 + n) } : undefined
  } catch {
    return undefined
  }
}

const stringMap = (value: unknown): Record<string, string> | undefined => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined
  const entries = Object.entries(value)
  return entries.every(([, v]) => typeof v === "string") ? (Object.fromEntries(entries) as Record<string, string>) : undefined
}

export const encodeRequest = (r: RelayRequest): Uint8Array => pack({ method: r.method, path: r.path, headers: r.headers }, r.body)

export function decodeRequest(bytes: Uint8Array): RelayRequest | undefined {
  const parts = unpack(bytes)
  const { method, path } = parts?.head ?? {}
  const headers = stringMap(parts?.head.headers)
  if (!parts || typeof method !== "string" || typeof path !== "string" || !path.startsWith("/") || !headers) return undefined
  return { method, path, headers, body: parts.body }
}

export const encodeResponse = (r: RelayResponse): Uint8Array => pack({ status: r.status, headers: r.headers }, r.body)

export function decodeResponse(bytes: Uint8Array): RelayResponse | undefined {
  const parts = unpack(bytes)
  const status = parts?.head.status
  const headers = stringMap(parts?.head.headers)
  if (!parts || typeof status !== "number" || !headers) return undefined
  return { status, headers, body: parts.body }
}

// A message of a socket, inside the sealing: its kind, then its bytes. The first one (OPEN) is the path to open on the
// server, as JSON: {"path": "/rpc"}. Text and binary messages then go both ways in order.
export const SocketKind = { OPEN: 0, TEXT: 1, BINARY: 2 } as const
export const encodeSocket = (kind: number, payload: Uint8Array): Uint8Array => concat(Uint8Array.of(kind), payload)
export function decodeSocket(bytes: Uint8Array): { kind: number; payload: Uint8Array } | undefined {
  return bytes.length > 0 ? { kind: bytes[0]!, payload: bytes.subarray(1) } : undefined
}
