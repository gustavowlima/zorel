import { expect, test, vi } from "vitest"
import { tauriLiveBridge } from "./live-bridge"

const make = () => {
  let emit: (e: unknown) => void = () => {}
  const call = vi.fn(async () => undefined)
  let resolveId: (id: number) => void = () => {}
  const id = new Promise<number>((resolve) => {
    resolveId = resolve
  })
  const mute = vi.fn()
  const openChannel = vi.fn((_c: string, _a: unknown, on: (e: unknown) => void) => {
    emit = on
    return { id, mute }
  })
  return { bridge: tauriLiveBridge({ call: call as never, openChannel: openChannel as never }), call, openChannel, emit: (e: unknown) => emit(e), resolveId, mute }
}

test("frames wait for the socket id, then go up as raw bytes with x-socket-id; frames in arrive as bytes", async () => {
  const t = make()
  const events: unknown[] = []
  const socket = t.bridge.open("/api/live/a1", (e) => events.push(e))
  expect(t.openChannel).toHaveBeenCalledWith("engine_socket_open", { path: "/api/live/a1" }, expect.any(Function))
  socket.send(new Uint8Array([1, 2]))
  expect(t.call).not.toHaveBeenCalled()
  t.resolveId(7)
  await vi.waitFor(() => expect(t.call).toHaveBeenCalledWith("engine_socket_send_binary", new Uint8Array([1, 2]), { headers: { "x-socket-id": "7" } }))
  t.emit({ kind: "open" })
  t.emit({ kind: "binary", bytes: btoa("\u0001\u0002") })
  t.emit({ kind: "close", code: 4404 })
  expect(events).toEqual([{ kind: "open" }, { kind: "binary", bytes: new Uint8Array([1, 2]) }, { kind: "close", code: 4404 }])
  socket.close()
  expect(t.mute).toHaveBeenCalled()
  expect(t.call).toHaveBeenCalledWith("engine_socket_close", { id: 7 })
})
