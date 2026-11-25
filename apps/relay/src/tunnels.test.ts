import { describe, expect, test } from "bun:test"
import { createTunnels, TunnelError } from "./tunnels.ts"

// A fake Cloudflare: records every call, answers from a script keyed by "METHOD path-suffix".
function fakeCloudflare(fail?: string) {
  const calls: Array<{ method: string; path: string; body: unknown; auth: string | null }> = []
  const fetchFn = (async (url: string | URL | Request, init?: RequestInit) => {
    const path = new URL(String(url)).pathname.replace(/^\/client\/v4/, "")
    const method = init?.method ?? "GET"
    calls.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : undefined, auth: new Headers(init?.headers).get("authorization") })
    const key = `${method} ${path}`
    if (fail && key.includes(fail)) return Response.json({ success: false, errors: [{ message: "boom" }], result: null }, { status: 500 })
    if (method === "POST" && path.endsWith("/cfd_tunnel")) return Response.json({ success: true, errors: [], result: { id: "t-1" } })
    if (path.endsWith("/token")) return Response.json({ success: true, errors: [], result: "TOKEN-VALUE" })
    if (path.endsWith("/configurations")) return Response.json({ success: true, errors: [], result: {} })
    if (method === "POST" && path.endsWith("/dns_records")) return Response.json({ success: true, errors: [], result: { id: "r-1" } })
    return Response.json({ success: true, errors: [], result: {} })
  }) as unknown as typeof fetch
  const cf = createTunnels({ accountId: "acc", zoneId: "zone", zone: "zorel.dev", apiToken: "test-token-not-real", fetch: fetchFn })
  return { cf, calls }
}

describe("provisioning an install", () => {
  test("makes the tunnel, reads its token, routes the hostname, and points its DNS name at the tunnel", async () => {
    const { cf, calls } = fakeCloudflare()
    const made = await cf.provision("install-abc123", "http://127.0.0.1:4318")
    expect(made).toEqual({ tunnelId: "t-1", recordId: "r-1", hostname: "install-abc123.zorel.dev", token: "TOKEN-VALUE" })
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      "POST /accounts/acc/cfd_tunnel",
      "GET /accounts/acc/cfd_tunnel/t-1/token",
      "PUT /accounts/acc/cfd_tunnel/t-1/configurations",
      "POST /zones/zone/dns_records"
    ])
    expect(calls[0]!.body).toEqual({ name: "zorel-install-abc123", config_src: "cloudflare" })
    expect(calls[2]!.body).toEqual({ config: { ingress: [{ hostname: "install-abc123.zorel.dev", service: "http://127.0.0.1:4318" }, { service: "http_status:404" }] } })
    expect(calls[3]!.body).toEqual({ type: "CNAME", name: "install-abc123.zorel.dev", content: "t-1.cfargotunnel.com", proxied: true })
  })

  test("sends the token only as a bearer header", async () => {
    const { cf, calls } = fakeCloudflare()
    await cf.provision("install-abc123", "http://127.0.0.1:4318")
    expect(calls.every((c) => c.auth === "Bearer test-token-not-real")).toBe(true)
    expect(JSON.stringify(calls.map((c) => c.body))).not.toContain("test-token-not-real")
  })

  test("an install id that isn't a DNS label is refused before any call", async () => {
    const { cf, calls } = fakeCloudflare()
    await expect(cf.provision("Bad.Name", "http://127.0.0.1:4318")).rejects.toBeInstanceOf(TunnelError)
    expect(calls).toHaveLength(0)
  })

  test("a failed step deletes the tunnel it made, and the error says which call failed", async () => {
    const { cf, calls } = fakeCloudflare("configurations")
    await expect(cf.provision("install-abc123", "http://127.0.0.1:4318")).rejects.toThrow(/PUT .*configurations: boom/)
    expect(calls.at(-1)).toMatchObject({ method: "DELETE", path: "/accounts/acc/cfd_tunnel/t-1" })
    expect(calls.some((c) => c.method === "POST" && c.path.endsWith("/dns_records"))).toBe(false)
  })
})

describe("retiring an install", () => {
  test("removes the DNS name first, then the tunnel", async () => {
    const { cf, calls } = fakeCloudflare()
    await cf.retire({ tunnelId: "t-1", recordId: "r-1" })
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(["DELETE /zones/zone/dns_records/r-1", "DELETE /accounts/acc/cfd_tunnel/t-1"])
  })
})
