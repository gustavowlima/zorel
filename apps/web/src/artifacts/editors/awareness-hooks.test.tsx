import { renderHook } from "@testing-library/react"
import { expect, test } from "vitest"
import { useAwarenessTick, usePublishPresence } from "./awareness-hooks"
import { testRooms } from "./test-room"

test("publishes the selection, keeps the identity, and drops it when the editor closes", () => {
  const [mine, other] = testRooms(2) as [ReturnType<typeof testRooms>[number], ReturnType<typeof testRooms>[number]]
  const tick = renderHook(() => useAwarenessTick(other))
  const { rerender, unmount } = renderHook(({ sel }) => usePublishPresence(mine, sel), { initialProps: { sel: { selection: { a: 1 } } as { selection: unknown } | null } })
  const local = () => mine.awareness.states().get(mine.doc.clientID)
  expect(local()).toMatchObject({ name: "Person 1", selection: { a: 1 } })
  expect(tick.result.current).toBeGreaterThan(0)
  rerender({ sel: null })
  expect(local()?.selection).toBeUndefined()
  rerender({ sel: { selection: { a: 2 } } })
  unmount()
  expect(local()).toMatchObject({ name: "Person 1" })
  expect(local()?.selection).toBeUndefined()
})
