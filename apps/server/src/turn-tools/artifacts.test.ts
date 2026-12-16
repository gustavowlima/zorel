import { afterEach, describe, expect, test } from "bun:test"
import type { ArtifactMeta, ArtifactShare } from "@zorel/contracts/artifacts"
import type { Step } from "@zorel/contracts"
import { Effect } from "effect"
import { type ArtifactsPort, artifacts, changedShare, focusNote, widens } from "./artifacts.ts"
import { answer } from "./tool-effects.ts"
import type { ToolPorts, TurnToolCtx, ToolResult } from "./context.ts"
import { ToolRefusal } from "./tool-effects.ts"

const base: ArtifactShare = { workspace: "none", agents: "view", rows: [{ subject: "person", id: "ana", level: "view" }] }

describe("sharing change", () => {
  test("narrowing does not widen; raising, adding and a wider base do", () => {
    expect(widens(base, changedShare(base, { workspace: "none", agents: "none" }))).toBe(false)
    expect(widens(base, changedShare(base, { remove: [{ subject: "person", id: "ana" }] }))).toBe(false)
    expect(widens(base, changedShare(base, { workspace: "view" }))).toBe(true)
    expect(widens(base, changedShare(base, { add: [{ subject: "person", id: "ana", level: "edit" }] }))).toBe(true)
    expect(widens(base, changedShare(base, { add: [{ subject: "agent", id: "x", level: "view" }] }))).toBe(true)
  })
  test("bad rows and levels are ignored", () => {
    expect(changedShare(base, { workspace: "all", add: [{ subject: "team", id: "t", level: "edit" }, null] })).toEqual(base)
  })
})

describe("turn context", () => {
  test("named in the tools' words", () => {
    expect(focusNote({ artifactId: "a1", kind: "sheet", version: 2, label: "B2:D9", target: "B2:D9" })).toContain("B2:D9")
  })
})

const log: string[] = []
const kept: Step[] = []
const wired: { current: ToolPorts } = { current: {} } // the ports a test gives the turn
const ctx = { get ports() { return wired.current }, step: () => Effect.sync(() => ({})), finish: (s: unknown, status: string) => Effect.sync(() => (log.push(status), s)), keep: (s: Step) => void kept.push(s), onWrite: () => void log.push("write"), rt: { askApproval: () => Effect.succeed("approved") } } as unknown as TurnToolCtx
const text = (r: ToolResult) => (r.content[0] as { text: string }).text
afterEach(() => { wired.current = {}; log.length = 0; kept.length = 0 })

describe("artifact tools", () => {
  test("create refuses a kind that cannot be made, and says when nothing is wired", async () => {
    expect((await Effect.runPromise(answer(artifacts.handle(ctx, "zorel_artifact_create", { kind: "slides", title: "x" })))).isError).toBe(true)
    expect((await Effect.runPromise(answer(artifacts.handle(ctx, "zorel_artifact_create", { kind: "sheet", title: "x" })))).isError).toBe(true)
  })
  test("a made artifact is kept on the reply with its id: the chat's card is drawn from it", async () => {
    const no = Effect.fail(new ToolRefusal({ message: "n" }))
    const made = { id: "a1", kind: "document", title: "Plan" } as ArtifactMeta
    wired.current = { artifacts: { list: () => Effect.succeed([]), read: () => no, create: () => Effect.succeed(made), share: () => no, setShare: () => no } }
    await Effect.runPromise(answer(artifacts.handle(ctx, "zorel_artifact_create", { kind: "document", title: "Plan" })))
    expect(kept.map((s) => [s.status, JSON.parse(s.args)])).toEqual([["ok", { artifact: "a1" }]])
    wired.current = { artifacts: { list: () => Effect.succeed([]), read: () => no, create: () => no, share: () => no, setShare: () => no } }
    await Effect.runPromise(answer(artifacts.handle(ctx, "zorel_artifact_create", { kind: "document", title: "Plan" })))
    expect(kept).toHaveLength(1)
  })
  test("narrowing a share applies without asking", async () => {
    const set: ArtifactShare[] = []
    const no = Effect.fail(new ToolRefusal({ message: "n" }))
    const port: ArtifactsPort = { list: () => Effect.succeed([]), read: () => no, create: () => no, share: () => Effect.succeed(base), setShare: (_c, _i, s) => Effect.sync(() => (set.push(s), s)) }
    wired.current = { artifacts: port }
    expect(text(await Effect.runPromise(answer(artifacts.handle(ctx, "zorel_artifact_share", { artifact: "a1", agents: "none" }))))).toContain("agents none")
    expect(set).toHaveLength(1)
  })
})
