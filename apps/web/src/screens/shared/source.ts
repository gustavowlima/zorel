// What a public link gives the page: the artifact's bytes with its kind and title, and a platform that can reach only that link.
// The viewers and the read-only editors ask the platform for everything, so there is nothing else of the server they can touch.
import type { ArtifactKind } from "@zorel/client"
import { type Platform, UnsupportedError } from "../../platform"

/** The id the page gives the artifact: the real one is not told. */
export const SHARED_ID = "shared"
export interface Shared { readonly kind: ArtifactKind; readonly title: string; readonly bytes: ArrayBuffer }
/** `password`: it needs one. `wrong`: that was not it. */
export type Refusal = "gone" | "password" | "wrong" | "limited" | "failed"

const REFUSALS: Readonly<Record<number, Refusal>> = { 401: "password", 404: "gone", 429: "limited" }
const read = (token: string, password: string | undefined, rest = "") =>
  fetch(`/api/public/artifacts/${encodeURIComponent(token)}${rest}`, { credentials: "omit", redirect: "error", ...(password !== undefined && { headers: { "x-zorel-link-password": password } }) })

export async function openShared(token: string, password?: string): Promise<Shared | Refusal> {
  if (!token) return "gone"
  try {
    const answer = await read(token, password)
    if (!answer.ok) return answer.status === 401 && password !== undefined ? "wrong" : (REFUSALS[answer.status] ?? "failed")
    return { kind: (answer.headers.get("x-zorel-kind") ?? "other") as ArtifactKind, title: decodeURIComponent(answer.headers.get("x-zorel-title") ?? ""), bytes: await answer.arrayBuffer() }
  } catch {
    return "failed"
  }
}

const FILE = /^\/api\/artifacts\/([^/?]+)\/(bytes|thumb|sheet)(?:\?|$)/

export function sharedPlatform(token: string, password: string | undefined, shared: Shared): Platform {
  const file = async (path: string): Promise<unknown> => {
    const [, id, what] = FILE.exec(path) ?? []
    if (id === undefined) throw new UnsupportedError(path)
    if (id === SHARED_ID && what === "bytes") return shared.bytes.slice(0) // a copy: a viewer may hand its buffer to a worker
    // shortcut: a board's pictures come whole, not as thumbnails; add a thumb route if shared boards get heavy.
    const answer = await read(token, password, what === "sheet" ? "/sheet" : `/parts/${id}`)
    if (!answer.ok) throw new Error(String(answer.status))
    return what === "sheet" ? answer.json() : answer.arrayBuffer()
  }
  const calls: Readonly<Record<string, (args: Record<string, unknown>) => Promise<unknown>>> = {
    engine_base: async () => location.origin,
    engine_download: (args) => file(String(args.path)),
    engine_request: (args) => (args.method === "GET" ? file(String(args.path)) : Promise.reject(new UnsupportedError(String(args.path)))),
    open_external: async (args) => {
      if (/^https?:\/\//i.test(String(args.url))) window.open(String(args.url), "_blank", "noopener,noreferrer")
    }
  }
  return {
    kind: "web",
    call: <T,>(command: string, args = {}) => (calls[command]?.(args as Record<string, unknown>) ?? Promise.reject(new UnsupportedError(command))) as Promise<T>,
    openChannel: (command) => {
      const id = Promise.reject(new UnsupportedError(command))
      id.catch(() => {})
      return { id, mute() {} }
    },
    supports: () => false
  }
}
