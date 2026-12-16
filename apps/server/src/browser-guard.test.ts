import { expect, test } from "bun:test"
import { Effect } from "effect"
import { addressBlocked, openScheme, publicAddresses } from "./browser-guard.ts"

const dns = (map: Record<string, string[]>) => (h: string) => Effect.succeed(map[h] ?? [])

test("private, loopback, link-local, metadata and mapped addresses are refused; public ones pass", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "::", "fe80::1", "fc00::1", "fd12::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:169.254.169.254", "64:ff9b::a00:1", "2002:7f00:1::"])
    expect([ip, addressBlocked(ip)]).toEqual([ip, true])
  for (const ip of ["8.8.8.8", "1.1.1.1", "172.32.0.1", "2606:4700:4700::1111", "::ffff:8.8.8.8"]) expect([ip, addressBlocked(ip)]).toEqual([ip, false])
})

test("only a public destination is reached, by address or by what a name resolves to", async () => {
  const r = dns({ "example.com": ["93.184.216.34"], "evil.test": ["127.0.0.1"], "mixed.test": ["8.8.8.8", "10.0.0.5"] })
  const to = (host: string) => Effect.runPromise(publicAddresses(host, r).pipe(Effect.catchTag("Refused", () => Effect.succeed("refused" as const))))
  expect(await to("example.com")).toEqual(["93.184.216.34"])
  expect(await to("8.8.8.8")).toEqual(["8.8.8.8"])
  for (const h of ["localhost", "LOCALHOST.", "127.0.0.1", "[::1]", "169.254.169.254", "metadata.google.internal", "app.internal", "evil.test", "mixed.test", "nope.test", "2130706433", ""]) expect([h, await to(h)]).toEqual([h, "refused"])
})

test("a page asks only for the web, or for what carries no network", () => {
  for (const u of ["https://example.com/", "http://a.b", "data:text/html,hi", "blob:https://a.b/1", "about:blank"]) expect([u, openScheme(u)]).toEqual([u, true])
  for (const u of ["file:///etc/passwd", "ftp://example.com/", "chrome://settings", "javascript:alert(1)", "nope"]) expect([u, openScheme(u)]).toEqual([u, false])
})
