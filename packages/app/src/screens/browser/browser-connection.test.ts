import { afterEach, expect, test } from "vitest"
import { setSocketBridge, platformSocketBridge, type SocketEvent } from "../terminal/socket"
import { BrowserConnection } from "./browser-connection"

afterEach(() => setSocketBridge(platformSocketBridge))

test("frames wait for the socket, messages and frames come down, five drops end it", () => {
  const sockets: Array<{ path: string; emit: (e: SocketEvent) => void; sent: string[] }> = []
  setSocketBridge({
    open: (path, emit) => {
      const socket = { path, emit, sent: [] as string[] }
      sockets.push(socket)
      return { send: (t) => socket.sent.push(t), close: () => {} }
    }
  })
  const seen: string[] = []
  const timers: Array<() => void> = []
  const conn = new BrowserConnection("c 1", { onMessage: (m) => seen.push(String(m.t)), onFrame: (b) => seen.push(`frame ${b.length}`), onClosed: () => seen.push("closed") }, (_, then) => (timers.push(then), 0 as never))
  expect(sockets[0]?.path).toBe("/api/browser?chat=c%201")
  conn.send({ t: "reload" })
  expect(sockets[0]?.sent).toEqual([])
  sockets[0]?.emit({ kind: "open" })
  expect(sockets[0]?.sent).toEqual([JSON.stringify({ t: "reload" })])
  sockets[0]?.emit({ kind: "text", text: JSON.stringify({ t: "state" }) })
  sockets[0]?.emit({ kind: "binary", bytes: new Uint8Array(3) })
  expect(seen).toEqual(["state", "frame 3"])
  for (let i = 0; i < 6; i++) {
    sockets.at(-1)?.emit({ kind: "close", code: null })
    timers.shift()?.()
  }
  expect(seen.at(-1)).toBe("closed")
})
