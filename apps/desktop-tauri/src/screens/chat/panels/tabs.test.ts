import { describe, expect, test } from "vitest"
import { afterClose, ALL_TABS, keyedWidth, offered, type TabContext } from "./tabs"

const shown = (at: Partial<TabContext>) => ALL_TABS.filter((tab) => offered(tab, { folder: false, repo: false, edited: false, team: false, ...at }))

describe("tabs offered", () => {
  test("a chat without a folder only has the browser", () => expect(shown({})).toEqual(["browser"]))
  test("a plain folder: no diff, no PR, no worktrees", () => expect(shown({ folder: true })).toEqual(["files", "browser", "terminal"]))
  test("edited files: the diff", () => expect(shown({ folder: true, edited: true })).toEqual(["changes", "files", "browser", "terminal"]))
  test("a git folder offers everything but the people", () =>
    expect(shown({ folder: true, repo: true })).toEqual(["changes", "git", "files", "browser", "terminal", "worktrees"]))
  test("a team server offers Members, this computer never does", () => {
    expect(offered("members", { folder: false, repo: false, edited: false, team: true })).toBe(true)
    expect(offered("members", { folder: true, repo: true, edited: true, team: false })).toBe(false)
  })
})

test("an arrow key moves the edge one step within the limits", () => {
  expect(keyedWidth(560, 32, 360, 900)).toBe(592)
  expect(keyedWidth(560, -32, 360, 900)).toBe(528)
  expect(keyedWidth(370, -32, 360, 900)).toBe(360)
  expect(keyedWidth(890, 32, 360, 900)).toBe(900)
  expect(keyedWidth(300, 0, 360, 300)).toBe(360)
})

test("closing a tab shows the one before it; the last one closed leaves none", () => {
  expect(afterClose(["files", "git", "browser"], "git")).toEqual({ tabs: ["files", "browser"], current: "files" })
  expect(afterClose(["files", "git"], "files")).toEqual({ tabs: ["git"], current: "git" })
  expect(afterClose(["files"], "files")).toEqual({ tabs: [], current: undefined })
})
