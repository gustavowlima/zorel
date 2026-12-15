// The client's room against a fake bridge: it asks for the room's sync when it opens, reconnects after a dropped socket
// with backoff, and stops after the codes the server uses to say "not for you". The server side is in
// apps/server/src/live/rooms.test.ts, which runs this client against the real room.
import { expect, test } from "bun:test"
import { joinRoom, type LiveEvent } from "./live.ts"

const fake = () => {
  const opened: Array<{ path: string; emit: (e: LiveEvent) => void; sent: Uint8Array[]; closed: boolean }> = []
  return {
    opened,
    bridge: {
      open: (path: string, emit: (e: LiveEvent) => void) => {
        const s = { path, emit, sent: [] as Uint8Array[], closed: false }
        opened.push(s)
        return { send: (b: Uint8Array) => void s.sent.push(b), close: () => {
            s.closed = true
          }
        }
      }
    }
  }
}
const until = async (ok: () => boolean) => {
  for (let i = 0; i < 200 && !ok(); i++) await Bun.sleep(5)
  expect(ok()).toBe(true)
}

test("on open it sends its sync step 1; after a dropped socket it opens again; after 4404 it stays closed", async () => {
  const f = fake()
  const room = joinRoom("a1", f.bridge, { backoff: { first: 1, max: 4 } })
  expect(f.opened[0]?.path).toBe("/api/live/a1")
  expect(room.status()).toBe("connecting")
  f.opened[0]!.emit({ kind: "open" })
  expect(room.status()).toBe("open")
  expect(f.opened[0]!.sent[0]?.[0]).toBe(0) // a sync message
  f.opened[0]!.emit({ kind: "close", code: null })
  expect(room.status()).toBe("connecting")
  await until(() => f.opened.length === 2)
  f.opened[1]!.emit({ kind: "open" })
  expect(room.status()).toBe("open")
  f.opened[1]!.emit({ kind: "close", code: 4404 })
  expect(room.status()).toBe("closed")
  await Bun.sleep(20)
  expect(f.opened.length).toBe(2)
  room.destroy()
})

test("a frame it cannot read is skipped, not thrown", () => {
  const f = fake()
  const room = joinRoom("a1", f.bridge)
  f.opened[0]!.emit({ kind: "open" })
  const warn = console.warn
  console.warn = () => {}
  f.opened[0]!.emit({ kind: "binary", bytes: new Uint8Array([0, 7]) })
  console.warn = warn
  expect(room.status()).toBe("open")
  room.destroy()
  expect(f.opened[0]!.closed).toBe(true)
})
