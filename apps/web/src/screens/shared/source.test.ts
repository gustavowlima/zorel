import { afterEach, expect, test, vi } from "vitest"
import { openShared, SHARED_ID, sharedPlatform } from "./source"

afterEach(() => vi.unstubAllGlobals())
const bytes = new TextEncoder().encode("hi").buffer as ArrayBuffer
const answers = (map: Record<string, Response>) => {
  const fetch = vi.fn(async (path: string, _init?: RequestInit) => map[path] ?? new Response(null, { status: 404 }))
  vi.stubGlobal("fetch", fetch)
  return fetch
}

test("a link opens to its kind, title and bytes; each refusal is told apart, a wrong password from a missing one", async () => {
  answers({ "/api/public/artifacts/t": new Response("hi", { headers: { "x-zorel-kind": "board", "x-zorel-title": "Pra%C3%A7a" } }) })
  expect(await openShared("t")).toMatchObject({ kind: "board", title: "Praça" })
  expect([await openShared("other"), await openShared("")]).toEqual(["gone", "gone"])
  answers({ "/api/public/artifacts/t": new Response(null, { status: 401 }) })
  expect([await openShared("t"), await openShared("t", "nope")]).toEqual(["password", "wrong"])
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("offline"))))
  expect(await openShared("t")).toBe("failed")
})

test("the page reaches only what the link opens, with its password and never a cookie", async () => {
  const fetch = answers({ "/api/public/artifacts/t/parts/p1": new Response("png") })
  const p = sharedPlatform("t", "hunter22", { kind: "board", title: "x", bytes })
  expect(new Uint8Array(await p.call("engine_download", { path: `/api/artifacts/${SHARED_ID}/bytes?v=1` }))).toEqual(new Uint8Array(bytes))
  expect(fetch).not.toHaveBeenCalled()
  await p.call("engine_download", { path: "/api/artifacts/p1/thumb?w=480" })
  expect(fetch).toHaveBeenCalledWith("/api/public/artifacts/t/parts/p1", expect.objectContaining({ credentials: "omit", headers: { "x-zorel-link-password": "hunter22" } }))
  for (const call of [p.call("engine_download", { path: "/api/chats" }), p.call("engine_request", { method: "POST", path: "/api/artifacts/p1/bytes" }), p.call("engine_rpc", {})]) await expect(call).rejects.toThrow()
})
