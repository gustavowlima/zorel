import { afterEach, describe, expect, test } from "bun:test"
import type { ArtifactMeta, ArtifactShare } from "@zorel/contracts/artifacts"
import type { Step } from "@zorel/contracts"
import { Effect } from "effect"
import { type ArtifactsPort, artifacts, changedShare, focusNote, widens } from "./artifacts"
import { answer } from "./tool-effects"
import type { ToolPorts, TurnToolCtx, ToolResult } from "./context"
import { ToolRefusal } from "./tool-effects"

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
    wired.current = { artifacts: { list: () => Effect.succeed([]), read: () => no, create: () => Effect.succeed(made), page: () => no, share: () => no, setShare: () => no } }
    await Effect.runPromise(answer(artifacts.handle(ctx, "zorel_artifact_create", { kind: "document", title: "Plan" })))
    expect(kept.map((s) => [s.status, JSON.parse(s.args)])).toEqual([["ok", { artifact: "a1" }]])
    wired.current = { artifacts: { list: () => Effect.succeed([]), read: () => no, create: () => no, page: () => no, share: () => no, setShare: () => no } }
    await Effect.runPromise(answer(artifacts.handle(ctx, "zorel_artifact_create", { kind: "document", title: "Plan" })))
    expect(kept).toHaveLength(1)
  })
  test("a page is made or replaced through the port, kept on the reply, and refused when empty, unnamed or too large", async () => {
    const no = Effect.fail(new ToolRefusal({ message: "n" }))
    const asked: unknown[] = []
    wired.current = { artifacts: { list: () => Effect.succeed([]), read: () => no, create: () => no, share: () => no, setShare: () => no, page: (_c, input) => Effect.sync(() => (asked.push(input), { id: "p1", kind: "html", title: "Loan" } as ArtifactMeta)) } }
    const write = (args: Record<string, unknown>) => Effect.runPromise(answer(artifacts.handle(ctx, "zorel_page_write", args)))
    expect((await write({ title: "Loan", html: "<h1>1</h1>" })).isError).toBeFalsy()
    expect((await write({ artifact: "p1", html: "<h1>2</h1>" })).isError).toBeFalsy()
    expect(asked).toEqual([{ id: "", title: "Loan", html: "<h1>1</h1>" }, { id: "p1", title: "", html: "<h1>2</h1>" }])
    expect(kept.map((s) => JSON.parse(s.args))).toEqual([{ artifact: "p1" }, { artifact: "p1" }])
    for (const bad of [{ title: "Loan", html: " " }, { html: "<p>x</p>" }, { title: "Loan", html: "é".repeat(256 * 1024 + 1) }]) expect((await write(bad)).isError).toBe(true)
    expect(asked).toHaveLength(2)
  })
  test("narrowing a share applies without asking", async () => {
    const set: ArtifactShare[] = []
    const no = Effect.fail(new ToolRefusal({ message: "n" }))
    const port: ArtifactsPort = { list: () => Effect.succeed([]), read: () => no, create: () => no, page: () => no, share: () => Effect.succeed(base), setShare: (_c, _i, s) => Effect.sync(() => (set.push(s), s)) }
    wired.current = { artifacts: port }
    expect(text(await Effect.runPromise(answer(artifacts.handle(ctx, "zorel_artifact_share", { artifact: "a1", agents: "none" }))))).toContain("agents none")
    expect(set).toHaveLength(1)
  })
  test("sharing the person changed while the card waited isn't written over", async () => {
    const set: ArtifactShare[] = []
    const no = Effect.fail(new ToolRefusal({ message: "n" }))
    const now = [base, { ...base, agents: "none" as const }]
    wired.current = { artifacts: { list: () => Effect.succeed([]), read: () => no, create: () => no, page: () => no, share: () => Effect.sync(() => now.shift()!), setShare: (_c, _i, s) => Effect.sync(() => (set.push(s), s)) } }
    const r = await Effect.runPromise(answer(artifacts.handle(ctx, "zorel_artifact_share", { artifact: "a1", workspace: "view" })))
    expect([r.isError, text(r).startsWith("Not changed"), set, log]).toEqual([true, true, [], ["refused"]])
  })
})
