import { renderHook } from "@testing-library/react"
import type { SelectionContext } from "@zorel/client"
import * as Y from "yjs"
import { expect, test, vi } from "vitest"
import { localRoomOf } from "./local-room"
import { menuIcon } from "./menu-icons"
import { useAskAgent } from "./use-ask-agent"

const ctx = { artifactId: "a", kind: "board", version: 1, label: "L" } as SelectionContext

test("ask agent: publish reports, ask reports and opens the panel, unmount clears the selection", () => {
  const onSelection = vi.fn()
  const onAsk = vi.fn()
  const { result, unmount } = renderHook(() => useAskAgent({ onSelection, onAsk }))
  result.current.publish(ctx)
  result.current.ask(ctx)
  expect(onSelection).toHaveBeenCalledTimes(2)
  expect(onAsk).toHaveBeenCalledTimes(1)
  result.current.ask(null)
  expect(onSelection).toHaveBeenCalledTimes(2)
  unmount()
  expect(onSelection).toHaveBeenLastCalledWith(null)
})

test("local room: the doc, nobody else present, setLocal is harmless", () => {
  const doc = new Y.Doc()
  const room = localRoomOf(doc)
  expect(room.doc).toBe(doc)
  expect(room.awareness.states().size).toBe(0)
  expect(() => room.awareness.setLocal(null)).not.toThrow()
})

test("menu icons: block rows reuse the doc commands' icons; prefixes fall back; unknown ids get none", () => {
  expect(menuIcon("to:h1")).toBe(menuIcon("h1"))
  expect(menuIcon("color:red")).toBe(menuIcon("color"))
  expect(menuIcon("new:image")).toBeDefined()
  expect(menuIcon("nothing-here")).toBeUndefined()
})

test("shortcuts read with the platform's keys", async () => {
  const { keys } = await import("./shortcut")
  expect(keys("Mod+Shift+8", true)).toBe("⌘⇧8")
  expect(keys("Mod+Alt+1", false)).toBe("Ctrl+Alt+1")
})

test("live boards: the selection of the open board is readable and goes away with it", async () => {
  const { liveSelection, registerLiveBoard } = await import("./live-boards")
  const off = registerLiveBoard("b1", () => ({ background: "default", elements: [] }), () => new Set(["x"]))
  expect([...liveSelection("b1")]).toEqual(["x"])
  off()
  expect(liveSelection("b1").size).toBe(0)
})
