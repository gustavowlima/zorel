import { expect, test } from "bun:test"
import type { Chat } from "@zorel/contracts"
import type { ChatStatus } from "@zorel/contracts/events"
import { setLocale } from "@zorel/i18n"
import { groupRecent, rowTime } from "./rows.ts"

const status = (chatId: string, state: ChatStatus["state"]): ChatStatus => ({ chatId, state, agentId: null, label: "", unread: false, updatedAt: 0 })

test("groupRecent keeps the order inside waiting, working and earlier, and drops empty groups", () => {
  const chats = ["a", "b", "c", "d"].map((id) => ({ id }) as Chat)
  const groups = groupRecent(chats, { a: status("a", "idle"), b: status("b", "waiting"), c: status("c", "failed") })
  expect(groups.map((g) => [g.id, g.chats.map((c) => c.id)])).toEqual([
    ["waiting", ["b"]],
    ["earlier", ["a", "c", "d"]]
  ])
})

test("rowTime: clock today, the word yesterday, nothing without a time", () => {
  setLocale("en")
  const now = new Date(2026, 10, 24, 15, 0).getTime()
  expect(rowTime(new Date(2026, 10, 24, 14, 21).getTime(), now)).toContain("21")
  expect(rowTime(new Date(2026, 10, 23, 9, 0).getTime(), now)).toBe("yesterday")
  expect(rowTime(undefined, now)).toBe("")
})
