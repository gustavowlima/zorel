// Where the server's own browser may go (security audit 2026-12-07, finding 5). On a team server the Chromium runs on the
// server host, so a page (or an injected agent) asking for loopback, a private network, link-local or a cloud metadata
// address would reach what only that host can. Only http(s) to a public address passes; data:, blob: and about: carry no
// network. Where a connection goes is decided where it is made, by the browser's way out (egress-proxy.ts): a redirect,
// a WebSocket and a name that changes its answer all pass there. Not applied on a computer's own Zorel, where an agent
// previewing its localhost dev server is the point; on a team server a browser reaches the previews of its own chats alone.
import { Data, Effect } from "effect"
import { lookup } from "node:dns/promises"
import { isIP } from "node:net"

const V4_BLOCKED: ReadonlyArray<readonly [string, number]> = [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24],
  ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3] // multicast and reserved to the top
]
const v4n = (ip: string) => ip.split(".").reduce((n, p) => n * 256 + Number(p), 0)
const inV4 = (n: number, [base, bits]: readonly [string, number]) => Math.floor(n / 2 ** (32 - bits)) === Math.floor(v4n(base) / 2 ** (32 - bits))
const v4Blocked = (ip: string) => V4_BLOCKED.some((r) => inV4(v4n(ip), r))

// The 16 bytes of an IPv6 address (`::` expanded; a trailing dotted v4 turned into two groups).
function v6Groups(ip: string): number[] | undefined {
  let s = ip.toLowerCase().replace(/^\[|\]$/g, "").split("%")[0]!
  const dotted = /(\d+\.\d+\.\d+\.\d+)$/.exec(s)?.[1]
  if (dotted) {
    const n = v4n(dotted)
    s = s.slice(0, -dotted.length) + `${Math.floor(n / 65536).toString(16)}:${(n % 65536).toString(16)}`
  }
  const [head, tail, extra] = s.split("::")
  if (extra !== undefined) return undefined
  const left = head ? head.split(":") : []
  const right = tail ? tail.split(":") : []
  const fill = tail === undefined ? [] : Array<string>(8 - left.length - right.length).fill("0")
  const groups = [...left, ...fill, ...right].map((g) => parseInt(g, 16))
  return groups.length === 8 && groups.every((g) => g >= 0 && g <= 0xffff) ? groups : undefined
}
function v6Blocked(ip: string): boolean {
  const g = v6Groups(ip)
  if (!g) return true // unreadable: refuse
  const embedded = `${g[6]! >> 8}.${g[6]! & 255}.${g[7]! >> 8}.${g[7]! & 255}`
  if (g.slice(0, 5).every((x) => x === 0) && (g[5] === 0xffff || g[5] === 0)) return v6Unspecified(g) || v4Blocked(embedded) // ::ffff:a.b.c.d and ::a.b.c.d
  if (g[0] === 0x64 && g[1] === 0xff9b) return v4Blocked(embedded) // NAT64
  if (g[0] === 0x2002) return v4Blocked(`${g[1]! >> 8}.${g[1]! & 255}.${g[2]! >> 8}.${g[2]! & 255}`) // 6to4
  return (g[0]! & 0xfe00) === 0xfc00 || (g[0]! & 0xffc0) === 0xfe80 || (g[0]! & 0xff00) === 0xff00 // unique local, link-local, multicast
}
const v6Unspecified = (g: number[]) => g.every((x) => x === 0) || (g.slice(0, 7).every((x) => x === 0) && g[7] === 1)

export const addressBlocked = (ip: string) => (isIP(ip) === 4 ? v4Blocked(ip) : isIP(ip) === 6 ? v6Blocked(ip) : true)

// What a page may ask for at all: file: and the browser's own pages don't go through the proxy.
const SCHEMES = new Set(["http:", "https:", "data:", "blob:", "about:"])
export const openScheme = (raw: string) => SCHEMES.has(URL.parse(raw)?.protocol ?? "")

const NAMES = ["localhost", "metadata.google.internal", "metadata"]
const NAME_SUFFIXES = [".localhost", ".local", ".internal", ".localdomain", ".home.arpa"]

/** A destination the server's browser may not reach. */
export class Refused extends Data.TaggedError("Refused")<{ readonly reason: string }> {}
export type Resolve = (host: string) => Effect.Effect<ReadonlyArray<string>, unknown>
const dns: Resolve = (host) => Effect.tryPromise(async () => (await lookup(host, { all: true })).map((a) => a.address))

/** The addresses of a host to connect to, all public; refused when any isn't (a name that points inside). */
export const publicAddresses = (name: string, resolve: Resolve = dns): Effect.Effect<ReadonlyArray<string>, Refused> =>
  Effect.gen(function* () {
    const host = name.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase()
    if (!host) return yield* new Refused({ reason: "no host" })
    if (isIP(host)) return addressBlocked(host) ? yield* new Refused({ reason: "a private or local address" }) : [host]
    if (NAMES.includes(host) || NAME_SUFFIXES.some((s) => host.endsWith(s))) return yield* new Refused({ reason: "a local name" })
    const addresses = yield* resolve(host).pipe(Effect.orElseSucceed(() => [] as ReadonlyArray<string>))
    if (!addresses.length) return yield* new Refused({ reason: "the name does not resolve" })
    return addresses.some(addressBlocked) ? yield* new Refused({ reason: "a name that points to a private or local address" }) : addresses
  })
