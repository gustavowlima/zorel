import { setLocale } from "@zorel/i18n"
import { beforeAll, expect, test } from "vitest"
import { daySamples, processLines, usageSplit, webLink, type Names } from "./processes"

beforeAll(() => setLocale("en"))

const usage = { cores: 8, cpu: 4, memory: 200, totalMemory: 1000, parts: [] }
const list = (over: object) => ({ connections: [], servers: [], sessions: [], terminals: [], usage, ...over }) as never
const names: Names = {
  turns: [],
  chatTitle: (id) => ({ c1: "Build the app", c2: "Docs" })[id],
  agentName: (id) => (id === "a1" ? "Ana" : "Zorel"),
  projectName: (id) => (id === "p1" ? "Site" : undefined),
  age: () => "5m"
}

test("a running turn and a shell can be stopped and closed from the list", () => {
  const lines = processLines(
    list({ terminals: [{ busy: true, chatId: "c1", cpu: 0, id: "t1", label: null, memory: 0, n: 1 }] }),
    { ...names, turns: [{ chatId: "c1", label: "Building" }] }
  )
  expect(lines.map((l) => l.action.id)).toEqual(["stop-turn-c1", "close-terminal-t1"])
  expect(lines[0]).toMatchObject({ title: "Building", detail: "Build the app", usage: undefined, open: { kind: "chat", id: "c1" } })
  expect(lines[1]).toMatchObject({ title: "Shell 1", detail: "Build the app · running a command", action: { act: { kind: "closeTerminal", chatId: "c1", id: "t1" } } })
})

test("a server opens its page and stops from the list; it belongs to its chat or to its project", () => {
  const server = { chatIds: ["c1"], command: "bun dev", cpu: 1, folder: "/app", memory: 1, nested: false, pid: 42, ports: [5173, 5174], projectId: null }
  const [one, shared, lost] = processLines(
    list({ servers: [server, { ...server, pid: 43, chatIds: ["c1", "c2"], projectId: "p1", nested: true }, { ...server, pid: 44, chatIds: [], projectId: null }] }),
    names
  )
  expect(one).toMatchObject({ key: "server-42", detail: "Build the app · /app :5173 :5174", open: { kind: "url", url: "http://localhost:5173" }, action: { id: "stop-42", act: { kind: "stopServer", pid: 42 } } })
  expect(shared).toMatchObject({ detail: "Site · /app :5173 :5174", nested: true })
  expect(lost!.detail.startsWith("General")).toBe(true)
})

test("a chat that is not listed reads as the hidden one; a remote connection has no use", () => {
  const lines = processLines(
    list({
      sessions: [{ key: "k 1", chatId: "zz", agentId: "a1", provider: "claude", usedAt: 1, cpu: 1, memory: 2 }],
      connections: [{ id: "m1", name: "Notion", local: false, cpu: 0, memory: 0 }, { id: "m2", name: "Playwright", local: true, cpu: 1, memory: 5 }]
    }),
    names
  )
  expect(lines[0]).toMatchObject({ title: "Ana · claude", detail: "Build with AI · last used 5m", action: { id: "close-k 1" } })
  expect(lines[1]).toMatchObject({ usage: undefined, detail: "Remote", open: { kind: "connectors" } })
  expect(lines[2]!.usage).toEqual({ cpu: 1, memory: 5 })
})

test("only web addresses open", () => {
  expect(webLink("http://localhost:5173")).toBe(true)
  expect(webLink(" HTTPS://a.test")).toBe(true)
  expect(webLink("file:///etc/passwd")).toBe(false)
  expect(webLink("javascript:alert(1)")).toBe(false)
})

test("the day chart keeps the last 24 hours and ends with the reading now", () => {
  const now = 100 * 3_600_000
  const history = [
    { at: now - 25 * 3_600_000, cpu: 1, memory: 9_000_000_000, parts: [] },
    { at: now - 3_600_000, cpu: 2, memory: 300, parts: [] }
  ] as never
  const { points, peak, top } = daySamples(history, usage, now)
  expect([points[0]!.memory, points.at(-1)!.memory]).toEqual([300, 200]) // the reading older than a day is dropped
  expect(peak).toBe(300)
  expect(top).toBe(64 * 1024 * 1024) // a scale never shorter than 64 MB
})

test("the day chart is spaced by time, not by reading, in fives so the axis lands on even times", () => {
  const minute = 60_000
  // Two readings together, then half an hour with the engine stopped.
  const history = [{ at: 0, cpu: 0, memory: 100, parts: [] }, { at: 5 * minute, cpu: 0, memory: 400, parts: [] }] as never
  const { points, peak } = daySamples(history, usage, 35 * minute)
  expect(points).toHaveLength(11) // ten equal steps of 3.5 minutes
  expect(points.map((p) => p.at / minute)).toEqual([0, 3.5, 7, 10.5, 14, 17.5, 21, 24.5, 28, 31.5, 35])
  expect(points[1]!.memory).toBe(310) // on the line between the first two
  expect(points.at(-1)!.memory).toBe(200)
  expect(peak).toBe(400) // the highest reading, even between two columns
  expect(daySamples([], usage, 0).points).toEqual([{ at: 0, memory: 200 }])
})

test("memory goes by part: only the parts that use some, with their shares", () => {
  const split = usageSplit({ ...usage, parts: [{ id: "app", cpu: 0, memory: 300 }, { id: "server", cpu: 0, memory: 100 }, { id: "other", cpu: 0, memory: 0 }] })
  expect(split?.total).toBe(400)
  expect(split?.parts.map((p) => [p.id, p.share])).toEqual([["app", 0.75], ["server", 0.25]])
  expect(usageSplit({ ...usage, parts: [] })).toBeUndefined()
})
