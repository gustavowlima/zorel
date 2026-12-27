// public/sw.js as the browser runs it, on a pretend worker.
import { expect, test, vi } from "vitest"
import source from "../../public/sw.js?raw"

function worker(open: Array<{ visibilityState: string }> = []) {
  const on: Record<string, (event: unknown) => void> = {}
  const shown: Array<{ body: string; options: Record<string, unknown>; close: () => void }> = []
  const windows = open.map((w) => ({ ...w, postMessage: vi.fn(), focus: vi.fn() }))
  const self = {
    addEventListener: (type: string, run: (event: unknown) => void) => (on[type] = run),
    clients: { matchAll: async () => windows, openWindow: vi.fn() },
    registration: {
      showNotification: async (_title: string, options: { body: string }) => void shown.push({ body: options.body, options, close: vi.fn() }),
      getNotifications: async () => shown
    },
    navigator: { setAppBadge: vi.fn() }
  }
  const fetch = vi.fn()
  new Function("self", "navigator", "fetch", source)(self, { language: "pt-BR" }, fetch)
  const fire = async (type: string, event: object) => {
    let work: Promise<unknown> | undefined
    const keep = (p: Promise<unknown>) => (work = Promise.resolve(p))
    on[type]!({ waitUntil: keep, respondWith: keep, ...event })
    return work
  }
  return { fire, shown, windows, self, fetch }
}
const push = { data: { json: () => ({ reason: "needs-you", chatId: "c1", waiting: 3 }) } }

test("a notice says why, carries the number, and opens its chat", async () => {
  const w = worker()
  await w.fire("push", push)
  expect(w.shown[0]).toMatchObject({ body: "Precisa de você", options: { tag: "c1", silent: false } })
  expect(w.shown[0]!.close).not.toHaveBeenCalled()
  expect(w.self.navigator.setAppBadge).toHaveBeenCalledWith(3)
  await w.fire("notificationclick", { notification: { close: vi.fn(), data: { chatId: "c1" } } })
  expect(w.self.clients.openWindow).toHaveBeenCalledWith("./#/chat/c1")
})

test("with Zorel in sight the notice is put away; pressed with it open, it goes to the chat there", async () => {
  const w = worker([{ visibilityState: "visible" }])
  await w.fire("push", push)
  expect(w.shown[0]!.options.silent).toBe(true)
  expect(w.shown[0]!.close).toHaveBeenCalled()
  await w.fire("notificationclick", { notification: { close: vi.fn(), data: { chatId: "c1" } } })
  expect(w.windows[0]!.postMessage).toHaveBeenCalledWith({ type: "zorel.open", hash: "#/chat/c1" })
  expect(w.self.clients.openWindow).not.toHaveBeenCalled()
})

test("a page that can't be reached, or a server that is down, gets our page; the rest is left alone", async () => {
  const w = worker()
  const go = (over: object = {}) => w.fire("fetch", { request: { mode: "navigate", method: "GET", url: "https://z.example/", ...over } }) as Promise<Response | undefined>
  w.fetch.mockRejectedValueOnce(new TypeError("offline"))
  expect(await (await go())!.text()).toContain("Sem conexão com o Zorel")
  w.fetch.mockResolvedValueOnce(new Response("bad gateway", { status: 502 }))
  expect(await (await go())!.text()).toContain("Tentar de novo")
  const fine = new Response("app")
  w.fetch.mockResolvedValueOnce(fine)
  expect(await go()).toBe(fine)
  expect(await go({ mode: "cors" })).toBeUndefined()
  expect(await go({ url: "https://z.example/api/workspace/export" })).toBeUndefined()
})
