import { expect, test } from "bun:test"
import { addressBlocked, blockedDestination } from "./browser-guard.ts"

const dns = (map: Record<string, string[]>) => async (h: string) => map[h] ?? []

test("private, loopback, link-local, metadata and mapped addresses are refused; public ones pass", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "::", "fe80::1", "fc00::1", "fd12::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:169.254.169.254", "64:ff9b::a00:1", "2002:7f00:1::"])
    expect([ip, addressBlocked(ip)]).toEqual([ip, true])
  for (const ip of ["8.8.8.8", "1.1.1.1", "172.32.0.1", "2606:4700:4700::1111", "::ffff:8.8.8.8"]) expect([ip, addressBlocked(ip)]).toEqual([ip, false])
})

test("only http(s) to a public destination goes out, by address or by what a name resolves to", async () => {
  const r = dns({ "example.com": ["93.184.216.34"], "evil.test": ["127.0.0.1"], "mixed.test": ["8.8.8.8", "10.0.0.5"] })
  expect(await blockedDestination("https://example.com/x", r)).toBeUndefined()
  expect(await blockedDestination("http://8.8.8.8/", r)).toBeUndefined()
  expect(await blockedDestination("data:text/html,hi", r)).toBeUndefined()
  for (const u of ["http://localhost:3000", "http://127.0.0.1", "http://2130706433/", "http://0x7f.1/", "http://[::1]/", "http://169.254.169.254/latest/meta-data", "http://metadata.google.internal/", "http://app.internal/", "http://evil.test/", "http://mixed.test/", "http://nope.test/", "file:///etc/passwd", "ftp://example.com/", "chrome://settings", "javascript:alert(1)"])
    expect([u, (await blockedDestination(u, r)) !== undefined]).toEqual([u, true])
})
