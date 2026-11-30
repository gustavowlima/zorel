import { expect, test } from "vitest"
import type { ProcessList } from "./types"
import { baseOf, FOLDER, firstStep, handleOf, keepsTurn, matches, ofChat, owns, withLead, withMember, withRole, withTeam, worktreeState } from "./rules"

const ana = { personId: "ana", role: "owner" as const }
const bia = { personId: "bia", role: "member" as const }

test("ticking adds a member and unticking never drops an owner", () => {
  const added = withMember([ana, bia], "rui", true)
  expect(added).toHaveLength(3)
  expect(added[2]?.role).toBe("member")
  expect(withMember(added, "bia", false)).toHaveLength(2)
  expect(withMember([ana, bia], "ana", false)).toHaveLength(2)
  expect(withMember([ana, bia], "bia", true)).toHaveLength(2)
})

test("a role changes for one person only; a private channel is always mine", () => {
  expect(withRole([ana, bia], "bia", "owner").map((p) => p.role)).toEqual(["owner", "owner"])
  expect(owns({ visibility: "private", people: [] }, "me")).toBe(true)
  expect(owns({ visibility: "shared", people: [ana, bia] }, "bia")).toBe(false)
  expect(owns({ visibility: "shared", people: [ana] }, "ana")).toBe(true)
  expect(owns({ visibility: "shared", people: [ana] }, undefined)).toBe(false)
})

test("a conflict outranks work in progress and work waiting", () => {
  const w = (ahead: number, files: number, conflict: boolean) => ({ ahead, files, conflict })
  expect(worktreeState(w(2, 1, true), true)).toBe("stateConflict")
  expect(worktreeState(w(2, 1, false), true)).toBe("stateWorking")
  expect(worktreeState(w(2, 0, false), false)).toBe("stateReady")
  expect(worktreeState(w(0, 3, false), false)).toBe("stateReady")
  expect(worktreeState(w(0, 0, false), false)).toBe("stateIdle")
})

test("the base is the first worktree's, else git's, else main", () => {
  expect(baseOf([{ base: null }, { base: "dev" }], "main")).toBe("dev")
  expect(baseOf([{ base: null }], "trunk")).toBe("trunk")
  expect(baseOf([], null)).toBe("main")
})

test("Changes keeps all turns, the folder's, or one agent's", () => {
  expect(keepsTurn(null, "a1", ["a1"])).toBe(true)
  expect(keepsTurn(FOLDER, "a1", ["a1"])).toBe(false)
  expect(keepsTurn(FOLDER, "a2", ["a1"])).toBe(true)
  expect(keepsTurn(FOLDER, null, ["a1"])).toBe(true)
  expect(keepsTurn("a1", "a1", ["a1"])).toBe(true)
  expect(keepsTurn("a1", "a2", ["a1"])).toBe(false)
})

test("a team adds whoever is in reach and not here yet, up to eight", () => {
  const callable = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"]
  expect(withTeam(["a", "b", "x"], callable, ["b"])).toEqual({ ids: ["b", "a"], added: ["a"], overflow: 0 })
  const full = withTeam(["c", "d", "e", "f", "g"], callable, ["a", "b", "h", "i", "j"])
  expect(full.added).toEqual(["c", "d", "e"])
  expect(full.overflow).toBe(2)
  expect(withLead(["a", "b", "c"], "c")).toEqual(["c", "a", "b"])
})

test("handles fold accents and punctuation; search folds too", () => {
  expect(handleOf("Ana Júlia!")).toBe("ana-julia")
  expect(handleOf("  --Rui--  ")).toBe("rui")
  expect(matches("julia", "Ana Júlia")).toBe(true)
  expect(matches("xyz", "Ana", ["dev"])).toBe(false)
  expect(matches("", "Ana")).toBe(true)
})

test("a chat keeps its own servers, shells and sessions, and its totals leave nested ones out", () => {
  const use = { cpu: 1, memory: 10 }
  const list = {
    servers: [
      { pid: 40, command: "vite", ports: [5173], chatIds: ["c1"], projectId: null, folder: "/p", nested: false, cpu: 4, memory: 100 },
      { pid: 41, command: "node watch", ports: [], chatIds: ["c1"], projectId: null, folder: "/p", nested: true, cpu: 1, memory: 20 },
      { pid: 42, command: "other", ports: [3000], chatIds: ["c2"], projectId: null, folder: "/q", nested: false, cpu: 50, memory: 500 }
    ],
    terminals: [
      { id: "t1", chatId: "c1", n: 1, label: null, busy: true, cpu: 3, memory: 10 },
      { id: "t2", chatId: "c2", n: 2, label: "api", busy: false, ...use }
    ],
    sessions: [
      { key: "s1", chatId: "c1", agentId: "a1", provider: "claude-cli", usedAt: 0, cpu: 2, memory: 30 },
      { key: "s2", chatId: "c2", agentId: null, provider: "codex", usedAt: 0, cpu: 7, memory: 70 }
    ],
    connections: [],
    usage: { cpu: 10, memory: 1000, cores: 8, totalMemory: 16000, parts: [] }
  } as unknown as ProcessList
  const mine = ofChat(list, "c1")
  expect(mine.rows).toHaveLength(4)
  expect(mine.rows[0]?.stop).toEqual({ type: "server", pid: 40 })
  expect(mine.cpu).toBe(4 + 3 + 2)
  expect(mine.memory).toBe(100 + 10 + 30)
  expect(ofChat(list, "none").rows).toEqual([])
})

test("the primary button sits on the first step not done", () => {
  expect(firstStep(true, true, true)).toBe("commit")
  expect(firstStep(false, true, true)).toBe("push")
  expect(firstStep(false, false, true)).toBe("pr")
  expect(firstStep(false, false, false)).toBe("")
})
