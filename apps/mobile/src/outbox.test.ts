import { expect, test } from "bun:test"
import { deliver, outboxOf } from "./outbox"

test("an unsent message stays with its chat, and takes a result that arrives after the screen left", async () => {
  let refuse = () => {}
  const out = { clientId: "c-1", text: "hi", at: 1, state: "sending", seen: [] } as const
  const done = deliver("dev1 chat1", out, () => new Promise((_, no) => (refuse = () => no(new Error("offline")))))
  expect(outboxOf("dev1 chat1")).toEqual([out])
  refuse()
  expect(await done).toBe(false)
  expect(outboxOf("dev1 chat1")).toEqual([{ ...out, state: "failed" }])
  expect(outboxOf("dev2 chat1")).toEqual([]) // another computer's chats never see it
})
