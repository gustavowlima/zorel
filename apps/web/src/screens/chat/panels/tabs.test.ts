import { describe, expect, test } from "vitest"
import { ALL_TABS, keyedWidth, offered, tabRow, type TabContext } from "./tabs"

const shown = (at: Partial<TabContext>) => ALL_TABS.filter((tab) => offered(tab, { folder: false, repo: false, edited: false, team: false, ...at }))

describe("tabs offered", () => {
  test("a chat without a folder has its steps, results and the browser", () => expect(shown({})).toEqual(["steps", "results", "browser"]))
  test("a plain folder: no diff, no PR, no worktrees", () => expect(shown({ folder: true })).toEqual(["steps", "results", "files", "browser", "terminal"]))
  test("edited files: the diff", () => expect(shown({ folder: true, edited: true })).toEqual(["steps", "results", "files", "changes", "browser", "terminal"]))
  test("a git folder offers everything but the people", () =>
    expect(shown({ folder: true, repo: true })).toEqual(["steps", "results", "files", "changes", "browser", "terminal", "git", "worktrees"]))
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

test("the open tab is always a word; what does not fit goes behind the menu", () => {
  const all = ALL_TABS.filter((tab) => tab !== "members")
  expect(tabRow(all, "steps", 460)).toEqual({ words: ["steps", "results", "files", "changes", "browser"], rest: ["terminal", "git", "worktrees"] })
  expect(tabRow(all, "git", 460).words).toEqual(["steps", "results", "files", "changes", "git"])
  expect(tabRow(all, "steps", 700).words.at(-1)).toBe("terminal")
})
