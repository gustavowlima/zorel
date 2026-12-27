import { expect, test } from "bun:test"
import { createEngine, EngineError, type Transport } from "../index"
import { findQuery, refusalOf } from "./panels"

type Call = { method: string; path: string; body?: unknown }
const record = (answer: (call: Call) => unknown) => {
  const calls: Call[] = []
  const transport: Transport = {
    request: async (method, path, body) => {
      const call = { method, path, body }
      calls.push(call)
      return answer(call)
    },
    rpc: async () => [],
    stream: () => () => {}
  }
  return { calls, engine: createEngine(transport) }
}

test("find sends flags only when on and globs only when not blank", () => {
  expect(findQuery({ text: "a b" })).toBe("text=a%20b")
  expect(findQuery({ text: "x", caseSensitive: true, regex: true, include: "*.ts, src", exclude: "  " })).toBe(
    "text=x&caseSensitive=1&regex=1&include=*.ts%2C%20src"
  )
})

test("a git status is decoded and a commit posts its message to the chat's own path", async () => {
  const status = { repo: true, branch: "main", base: null, upstream: null, ahead: 0, behind: 0, files: [], remote: false, gh: false, pr: null, commits: [], conflicts: [] }
  const { calls, engine } = record((call) => (call.path.endsWith("/git") ? status : { sha: "abc1234" }))
  expect((await engine.panels.gitStatus("c 1")).branch).toBe("main")
  expect(calls[0]?.path).toBe("/api/chats/c%201/git")
  expect(await engine.panels.gitCommit("c1", "fix it")).toEqual({ sha: "abc1234" })
  expect(calls[1]).toEqual({ method: "POST", path: "/api/chats/c1/git/commit", body: { message: "fix it" } })
})

test("a file operation goes to the fs endpoint and a delete answers the trash id", async () => {
  const { calls, engine } = record(() => ({ trashId: "t1" }))
  expect(await engine.panels.fs("c1", { op: "delete", paths: ["a.ts"] })).toEqual({ trashId: "t1" })
  expect(calls[0]).toEqual({ method: "POST", path: "/api/chats/c1/fs", body: { op: "delete", paths: ["a.ts"] } })
})

test("a team call on a local engine is no team, not an error", async () => {
  const { engine } = record(() => {
    throw new Error("not found")
  })
  expect(await engine.panels.team()).toBeUndefined()
})

test("the team is asked once: a local engine's 404 is not repeated", async () => {
  const { calls, engine } = record(() => {
    throw new Error("not found")
  })
  await engine.panels.team()
  await engine.panels.team()
  expect(calls.filter((c) => c.path === "/api/team")).toHaveLength(1)
})

test("git's own words come from the refusal body", async () => {
  const { engine } = record(() => {
    throw new Error(JSON.stringify({ _tag: "GitFailed", message: "nothing to commit" }))
  })
  const error = await engine.panels.gitCommit("c1", "x").catch((e: unknown) => e)
  expect(error).toBeInstanceOf(EngineError)
  expect(refusalOf(error)).toBe("nothing to commit")
  expect(refusalOf(error, (reason) => reason)).toBe("nothing to commit")
  expect(refusalOf(new EngineError("x", { message: "fatal", reason: "github_key" }), (reason) => `say:${reason}`)).toBe("say:github_key")
  expect(refusalOf(new Error("x"))).toBeUndefined()
})

test("the channel's people go as the whole list", async () => {
  const { calls, engine } = record(() => {
    throw new Error("stop")
  })
  await engine.panels.setPeople("c1", [{ personId: "u1", role: "owner" }]).catch(() => {})
  expect(calls[0]).toEqual({ method: "PUT", path: "/api/chats/c1/people", body: { people: [{ personId: "u1", role: "owner" }] } })
})
