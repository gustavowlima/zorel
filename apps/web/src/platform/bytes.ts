// Bytes as the shell hands them over: Tauri sends a JSON number array (commands) or a base64 string (channels), a browser
// gives an ArrayBuffer or a Uint8Array. One decoder for every caller (the terminal socket, the live-room bridge, downloads).

/** The bytes of whatever shape the shell sent; throws on a shape it does not know. */
export function toBytes(raw: unknown): Uint8Array {
  if (raw instanceof Uint8Array) return raw
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw)
  if (Array.isArray(raw)) return Uint8Array.from(raw as number[])
  if (typeof raw === "string") return Uint8Array.from(atob(raw), (c) => c.charCodeAt(0))
  throw new Error("platform: bytes of an unknown shape")
}
