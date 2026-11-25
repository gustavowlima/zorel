import { expect, test } from "bun:test"
import { Schema } from "effect"
import { AccessHost, AgentPermissions, MAX_ACCESS_HOSTS, normalizeAccessHost } from "./index.ts"

test("a site is a domain, a *.domain wildcard or an IPv4 address, with an optional port; stored lower-case", () => {
  for (const ok of ["api.example.com", "*.example.com", "registry.npmjs.org:443", "192.168.1.10", "10.0.0.1:8080", "a-b.c.co"]) expect([ok, normalizeAccessHost(ok)]).toEqual([ok, ok])
  expect(normalizeAccessHost("  Registry.NPMJS.org ")).toBe("registry.npmjs.org")
})

test("refused: a scheme, a path, a bare *, empty, a bare name without a dot, a wildcard on a TLD, a bad port or IP", () => {
  for (const bad of ["", "   ", "*", "https://x.com", "x.com/path", "localhost", "router", "*.com", "x.com:0", "x.com:65536", "x.com:", "256.1.1.1", "1.2.3", "a b.com", "x.com:443/y"])
    expect([bad, normalizeAccessHost(bad)]).toEqual([bad, undefined])
})

test("the schema takes only the canonical form, so the stored list has no two spellings of one site", () => {
  const decode = Schema.decodeUnknownSync(AccessHost)
  expect(decode("api.example.com")).toBe("api.example.com")
  expect(() => decode("API.example.com")).toThrow()
  expect(() => decode("https://api.example.com")).toThrow()
})

test("AgentPermissions takes an optional list of up to 50 sites; records without it stay valid", () => {
  const decode = Schema.decodeUnknownSync(AgentPermissions)
  const base = { web: true, browser: true, grants: {}, always: [] }
  expect(decode(base)).toEqual(base)
  expect(decode({ ...base, hosts: ["api.example.com", "*.example.org:443"] }).hosts).toEqual(["api.example.com", "*.example.org:443"])
  expect(() => decode({ ...base, hosts: ["https://api.example.com"] })).toThrow()
  expect(() => decode({ ...base, hosts: Array.from({ length: MAX_ACCESS_HOSTS + 1 }, (_, i) => `h${i}.example.com`) })).toThrow()
})
