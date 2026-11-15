// The phone's signed requests (packages/contracts capabilities.ts; design spec M4–M6 §0.1). A screen asks the matrix
// before it acts (`needsSignature`) and, for what decides, controls or changes for everyone, confirms the person with
// the phone's lock (confirm.tsx) and runs the request inside `signedAction`. Underneath, every request of the app goes
// through `signingFetch`: inside a confirmed action it signs what the matrix says must be signed; outside one it
// refuses to send it at all, so no screen can skip the lock by mistake. One confirmation, one action (its own retry
// included), never a window in which several pass.
import { needsSignature, signedHeaders } from "./signing.ts"
import type { Device } from "./pairing.ts"

// A request that must be signed, asked for outside a confirmed action (a screen that forgot the lock): never sent.
export class NeedsConfirmation extends Error {
  constructor(
    readonly method: string,
    readonly path: string
  ) {
    super(`zorel: ${method} ${path} needs the phone's lock first`)
  }
}

// The server refused this phone's signature (403 bad_signature): most often the phone's clock (±2 min).
export class SignatureRefused extends Error {}

let armed = 0

// Runs one confirmed action: the requests it makes are signed. Call it only after the phone's lock said yes.
export async function signedAction<A>(act: () => Promise<A>): Promise<A> {
  armed++
  try {
    return await act()
  } finally {
    armed--
  }
}

// The path with its query, as sent and as the server reads it (`url.pathname + url.search`): what the signature covers.
export function pathOf(url: string): string {
  const rest = /^[a-z][a-z\d+.-]*:\/\/[^/?#]*([^#]*)/i.exec(url)?.[1] ?? url.split("#")[0] ?? ""
  return rest === "" ? "/" : rest.startsWith("?") ? `/${rest}` : rest
}

const textOf = (body: unknown): string | undefined =>
  typeof body === "string" ? body : body instanceof Uint8Array ? new TextDecoder().decode(body) : body instanceof ArrayBuffer ? new TextDecoder().decode(new Uint8Array(body)) : undefined
const jsonOf = (text: string | undefined): unknown => {
  if (text === undefined) return undefined
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

// What a request adds: nothing when it's free (reading, working); the signature inside a confirmed action; otherwise it
// throws NeedsConfirmation. `body` exactly as sent.
export function signatureFor(d: Device, method: string, url: string, body: unknown, confirmed: boolean, nonce: () => string, now = Date.now()): Record<string, string> {
  const path = pathOf(url)
  const text = textOf(body)
  if (!needsSignature(d, method, path, jsonOf(text))) return {}
  if (!confirmed) throw new NeedsConfirmation(method.toUpperCase(), path)
  return signedHeaders(d, method.toUpperCase(), path, text, nonce(), now)
}

const withHeaders = (headers: HeadersInit | undefined, extra: Record<string, string>): HeadersInit => {
  if (headers instanceof Headers) {
    const out = new Headers(headers)
    for (const [k, v] of Object.entries(extra)) out.set(k, v)
    return out
  }
  if (Array.isArray(headers)) return [...headers, ...Object.entries(extra)]
  return { ...(headers ?? {}), ...extra }
}

const errorOf = (res: Response): Promise<unknown> =>
  res
    .clone()
    .json()
    .then((j: unknown) => (typeof j === "object" && j !== null && "error" in j ? j.error : undefined))
    .catch(() => undefined)

// The app's fetch for one device: signs inside a confirmed action, refuses outside one (see above).
export const signingFetch =
  (d: Device, base: typeof fetch, nonce: () => string): typeof fetch =>
  async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url
    const extra = signatureFor(d, init?.method ?? "GET", url, init?.body, armed > 0, nonce)
    const signed = Object.keys(extra).length > 0
    const res = await base(input, signed ? { ...init, headers: withHeaders(init?.headers, extra) } : init)
    if (signed && res.status === 403 && (await errorOf(res)) === "bad_signature") throw new SignatureRefused()
    return res
  }

// The answer's status when a request failed on one (HttpClientError's reason carries the response).
export const statusOf = (e: unknown): number | undefined => {
  const reason = (e as { reason?: { response?: { status?: unknown } } } | null)?.reason
  return typeof reason?.response?.status === "number" ? reason.response.status : undefined
}

// What a confirmed action's failure means for the person (design spec M4–M6 §0.2's errors).
export type ConfirmProblem = "lockFailed" | "noLock" | "clock" | "forbidden" | "offline" | "failed"
export function problemOf(e: unknown): ConfirmProblem {
  if (e instanceof SignatureRefused) return "clock"
  if (e instanceof NeedsConfirmation) return "failed"
  if (e instanceof TypeError) return "offline" // fetch's network failure
  const status = statusOf(e)
  if (status === 403) return "forbidden"
  if (status === undefined && (e as { _tag?: unknown } | null)?._tag === "HttpClientError") return "offline"
  return "failed"
}

// A socket that controls (the browser) or runs something (a terminal) opens signed: its handshake carries the headers.
// Call it only inside a confirmed action's moment (right after the phone's lock), as for a request.
export const socketSignature = (d: Device, path: string, nonce: string, now = Date.now()) => signedHeaders(d, "GET", path, undefined, nonce, now)
