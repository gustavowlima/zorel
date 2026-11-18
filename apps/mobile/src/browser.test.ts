// The browser's pure parts: what the socket says, what the screen shows, and where a finger lands on the page.
import { expect, test } from "bun:test"
import { browserPath, doingLine, frameUri, leaseLeft, messageOf, modeOf, NO_ZOOM, pinch, scrollFrame, tapFrame, toFrame } from "./browser.ts"

const VIEW = { w: 400, h: 250 }
const state = (over: Partial<{ userControl: boolean; yours: boolean; masked: boolean; mayControl: boolean }> = {}) => ({
  tabs: [{ id: "t1", title: "Painel", url: "https://loja.example/admin", active: true, owner: "agent-1", canGoBack: false, canGoForward: false, loading: false }],
  userControl: false,
  yours: true,
  masked: false,
  mayControl: false,
  leaseEndsAt: null,
  viewport: "desktop",
  ...over
})

test("the lease's time left: m:ss, rounded up, never negative, empty when nobody holds it", () => {
  expect(leaseLeft(null, 0)).toBe("")
  expect(leaseLeft(120_000, 0)).toBe("2:00")
  expect(leaseLeft(1_500, 1_000)).toBe("0:01")
  expect(leaseLeft(65_000, 0)).toBe("1:05")
  expect(leaseLeft(0, 5_000)).toBe("0:00")
})

test("the socket's text: only messages the contract knows", () => {
  expect(messageOf(JSON.stringify({ t: "state", ...state() }))?.t).toBe("state")
  expect(messageOf(JSON.stringify({ t: "act", agentId: "a", tool: "browser_click", target: "Salvar", x: 10, y: 20, at: 1 }))?.t).toBe("act")
  expect(messageOf(JSON.stringify({ t: "state", tabs: "no" }))).toBeUndefined()
  expect(messageOf("not json")).toBeUndefined()
  expect(browserPath("chat 1/2")).toBe("/api/browser?chat=chat%201%2F2")
  expect(frameUri(new Uint8Array([255, 216, 255]))).toBe("data:image/jpeg;base64,/9j/")
})

test("watching, driving, watch only, someone else's password", () => {
  expect(modeOf(undefined, false)).toBe("watch")
  expect(modeOf(state(), false)).toBe("watch")
  expect(modeOf(state({ masked: true }), false)).toBe("masked")
  // A phone drives only from a socket it opened signed, and only when the server says it may.
  expect(modeOf(state({ mayControl: true }), true)).toBe("control")
  expect(modeOf(state({ mayControl: false }), true)).toBe("watchOnly")
})

test("what the agent is doing, in the desktop's words", () => {
  expect(doingLine({ tool: "browser_click", target: "Salvar preços" }, "Leo")).toContain("Leo")
  expect(doingLine({ tool: "browser_click", target: "Salvar preços" }, "Leo")).toContain("“Salvar preços”")
  expect(doingLine({ tool: "something_new" }, "Leo")).toContain("Leo")
})

test("a finger on the page is a fraction of the frame, zoom included", () => {
  expect(toFrame({ x: 200, y: 125 }, VIEW)).toEqual({ x: 0.5, y: 0.5 })
  expect(toFrame({ x: -5, y: 900 }, VIEW)).toEqual({ x: 0, y: 1 })
  // Zoomed 2× on the top-left quarter: the screen's middle is the frame's first quarter.
  expect(toFrame({ x: 200, y: 125 }, VIEW, { scale: 2, x: 0, y: 0 })).toEqual({ x: 0.25, y: 0.25 })
  expect(tapFrame({ x: 100, y: 50 }, VIEW, NO_ZOOM)).toEqual({ t: "click", x: 0.25, y: 0.2, button: "left", clicks: 1 })
  expect(tapFrame({ x: 100, y: 50 }, VIEW, NO_ZOOM, 2, "right")).toMatchObject({ clicks: 2, button: "right" })
})

test("a pinch keeps the point under the fingers and the page on the screen", () => {
  const z = pinch(NO_ZOOM, { x: 100, y: 100 }, 2, VIEW)
  expect(z.scale).toBe(2)
  // The point under the fingers is the same place on the page before and after.
  expect(toFrame({ x: 100, y: 100 }, VIEW, z)).toEqual(toFrame({ x: 100, y: 100 }, VIEW, NO_ZOOM))
  expect(pinch(z, { x: 0, y: 0 }, 10, VIEW).scale).toBe(3)
  expect(pinch(z, { x: 0, y: 0 }, 0.1, VIEW)).toEqual(NO_ZOOM)
  // Never past the edges.
  const far = pinch(z, { x: 400, y: 250 }, 1.5, VIEW)
  expect(far.x).toBeGreaterThanOrEqual(VIEW.w - VIEW.w * far.scale)
  expect(far.x).toBeLessThanOrEqual(0)
})

test("a drag scrolls the page the other way, in the page's pixels", () => {
  // A 1280-wide frame on a 400-wide screen: 3.2 page pixels per point; dragging up 10 scrolls down 32.
  expect(scrollFrame({ x: 200, y: 125 }, VIEW, NO_ZOOM, { dx: 0, dy: -10 }, 1280)).toEqual({ t: "wheel", x: 0.5, y: 0.5, dx: 0, dy: 32 })
  expect(scrollFrame({ x: 200, y: 125 }, VIEW, { scale: 2, x: -200, y: -125 }, { dx: 0, dy: -10 }, 1280)).toMatchObject({ dy: 16 })
  expect(scrollFrame({ x: 0, y: 0 }, VIEW, NO_ZOOM, { dx: 5, dy: 0 }, undefined)).toMatchObject({ dx: -5, dy: 0 })
})
