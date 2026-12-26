import { beforeEach, expect, test } from "vitest"
import { dropShellPin, resetMemory, restore, setLayout, setSideTabs, shellPinned, sidePinned, toggleShellPin, toggleSidePin, updateMemory, type Workspace } from "./memory"

const none = (): Workspace => ({ sidePins: [], shellPins: {}, layouts: {}, sideTabs: {} })

test("side pins toggle in pin order", () => {
  let w = toggleSidePin(toggleSidePin(none(), "git"), "files")
  expect(w.sidePins).toEqual(["git", "files"])
  w = toggleSidePin(w, "git")
  expect(sidePinned(w, "files") && !sidePinned(w, "git")).toBe(true)
})

test("shell pins belong to their chat and drop with their shell", () => {
  const pin = (s: string) => ({ session: s, label: `Shell ${s}` })
  let w = toggleShellPin(toggleShellPin(toggleShellPin(none(), "a", pin("s1")), "a", pin("s2")), "b", pin("s3"))
  expect(shellPinned(w, "a", "s1") && !shellPinned(w, "b", "s1")).toBe(true)
  w = dropShellPin(w, "a", "s1")
  expect(w.shellPins.a).toEqual([pin("s2")])
  w = dropShellPin(w, "a", "s2")
  expect("a" in w.shellPins).toBe(false)
})

test("a remembered layout keeps only the shells still alive, each once", () => {
  const saved = [
    { split: "col" as const, sessions: ["a", "gone", "b"] },
    { split: "row" as const, sessions: ["b", "c"] },
    { split: "row" as const, sessions: ["gone"] }
  ]
  expect(restore(saved, ["a", "b", "c", "d"])).toEqual([
    { split: "col", sessions: ["a", "b"] },
    { split: "row", sessions: ["c"] },
    { split: "row", sessions: ["d"] }
  ])
  expect(restore([], ["x"])).toEqual([{ split: "row", sessions: ["x"] }])
})

test("an empty layout forgets the chat", () => {
  expect(setLayout(setLayout(none(), "a", [{ split: "row", sessions: ["x"] }]), "a", []).layouts).toEqual({})
})

test("a chat with no side tab open is forgotten", () => {
  const w = setSideTabs(none(), "a", { open: ["files", "git"], current: "git" })
  expect(w.sideTabs.a?.current).toBe("git")
  expect(setSideTabs(w, "a", { open: [], current: undefined }).sideTabs).toEqual({})
})

beforeEach(() => {
  localStorage.clear()
  resetMemory()
})

test("pins survive a reload of the page", () => {
  updateMemory((w) => toggleSidePin(w, "browser"))
  resetMemory()
  updateMemory((w) => w)
  expect(JSON.parse(localStorage.getItem("zorel.workspace") ?? "{}").sidePins).toEqual(["browser"])
})
