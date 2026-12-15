// Where the server's own browser may go (security audit 2026-12-07, finding 5). On a team server the Chromium runs on the
// server host, so a page (or an injected agent) asking for loopback, a private network, link-local or a cloud metadata
// address would reach what only that host can. Only http(s) to a public address passes; data:, blob: and about: carry no
// network. Run on every request of a context, redirects and subresources included (browser.ts). Not applied on a
// computer's own Zorel, where an agent previewing its localhost dev server is the point.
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

const NO_NETWORK = new Set(["data:", "blob:", "about:"])
const NAMES = ["localhost", "metadata.google.internal", "metadata"]
const NAME_SUFFIXES = [".localhost", ".local", ".internal", ".localdomain", ".home.arpa"]

/** Why a request must not go out, or undefined when it may. `resolve` is the DNS lookup (replaced in tests). */
export async function blockedDestination(raw: string, resolve: (host: string) => Promise<ReadonlyArray<string>> = async (h) => (await lookup(h, { all: true })).map((a) => a.address)): Promise<string | undefined> {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return "not a URL"
  }
  if (NO_NETWORK.has(url.protocol)) return undefined
  if (url.protocol !== "http:" && url.protocol !== "https:") return "only http and https"
  const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase()
  if (!host) return "no host"
  if (isIP(host)) return addressBlocked(host) ? "a private or local address" : undefined
  if (NAMES.includes(host) || NAME_SUFFIXES.some((s) => host.endsWith(s))) return "a local name"
  const addresses = await resolve(host).catch(() => undefined)
  if (!addresses?.length) return "the name does not resolve"
  return addresses.some(addressBlocked) ? "a name that points to a private or local address" : undefined
}
