import { afterEach, expect, test } from "vitest"
import { setSocketBridge, platformSocketBridge, type SocketEvent } from "./socket"
import { TerminalConnection, terminalPath } from "./terminal-connection"

afterEach(() => setSocketBridge(platformSocketBridge))

function fake() {
  const opened: Array<{ path: string; emit: (e: SocketEvent) => void; sent: string[]; closed: boolean }> = []
  setSocketBridge({
    open: (path, emit) => {
      const socket = { path, emit, sent: [] as string[], closed: false }
      opened.push(socket)
      return { send: (t) => socket.sent.push(t), close: () => (socket.closed = true) }
    }
  })
  return opened
}

test("the path names the chat, the size and what to attach to", () => {
  expect(terminalPath("c 1", { kind: "new" }, 80, 24)).toBe("/api/terminals?chat=c%201&cols=80&rows=24")
  expect(terminalPath("c", { kind: "run", script: "dev server" }, 80, 24)).toContain("&run=dev%20server")
  expect(terminalPath("c", { kind: "session", id: "s1" }, 80, 24)).toContain("&session=s1")
  expect(terminalPath("c", { kind: "worktree", agentId: "a1" }, 80, 24)).toContain("&agent=a1")
})

test("attached: the session and number come up, a resize goes down, output arrives as bytes", () => {
  const sockets = fake()
  const seen: string[] = []
  const conn = new TerminalConnection("c", { kind: "new" }, [80, 24], {
    onAttached: (id, n) => seen.push(`attached ${id} ${n}`),
    onOutput: (b) => seen.push(`bytes ${b.length}`),
    onEnded: () => seen.push("ended")
  })
  const s = sockets[0]!
  conn.input("ls\r") // before the socket is open: queued
  expect(s.sent).toEqual([])
  s.emit({ kind: "open" })
  expect(s.sent).toEqual([JSON.stringify({ t: "i", d: "ls\r" })])
  s.emit({ kind: "text", text: JSON.stringify({ t: "s", id: "s9", n: 2 }) })
  s.emit({ kind: "binary", bytes: new Uint8Array(5) })
  expect(seen).toEqual(["attached s9 2", "bytes 5"])
  expect(s.sent.at(-1)).toBe(JSON.stringify({ t: "r", c: 80, r: 24 }))
  conn.kill()
  expect(s.sent.at(-1)).toBe(JSON.stringify({ t: "k" }))
})

test("code 4000 ends the shell; a dropped socket reattaches to its session, five times at most", () => {
  const sockets = fake()
  const ended: number[] = []
  const timers: Array<() => void> = []
  const conn = new TerminalConnection("c", { kind: "run", script: "dev" }, [80, 24], { onAttached: () => {}, onOutput: () => {}, onEnded: () => ended.push(1) }, (_, then) => (timers.push(then), 0 as never))
  sockets[0]!.emit({ kind: "open" })
  sockets[0]!.emit({ kind: "text", text: JSON.stringify({ t: "s", id: "s1", n: 1 }) })
  sockets[0]!.emit({ kind: "close", code: 1006 })
  timers.shift()!()
  expect(sockets[1]!.path).toContain("session=s1")
  expect(sockets[1]!.path).not.toContain("run=")
  for (let i = 0; i < 5; i++) {
    sockets.at(-1)!.emit({ kind: "close", code: null })
    timers.shift()?.()
  }
  expect(ended).toEqual([1])
  const again = fake()
  const done: number[] = []
  new TerminalConnection("c", { kind: "new" }, [80, 24], { onAttached: () => {}, onOutput: () => {}, onEnded: () => done.push(1) })
  again[0]!.emit({ kind: "close", code: 4000 })
  expect(done).toEqual([1])
  void conn
})
