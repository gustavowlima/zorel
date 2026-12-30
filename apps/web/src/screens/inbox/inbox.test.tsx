import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { setLocale } from "@zorel/i18n"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

const engine = vi.hoisted(() => ({
  chats: { isAdminsOnly: () => false },
  changes: () => () => {},
  approvals: { closedTasks: vi.fn(), expired: vi.fn(), diary: vi.fn(), decide: vi.fn(), closeTask: vi.fn() },
  workspaces: { routines: vi.fn() }
}))
vi.mock("../../engine", () => ({ engine }))

import { fakeViewport } from "../../components/virtual-test-layout"
import { agent, approval, chat, Shell, task } from "../../shell/test-support"
import Inbox from "./index"

setLocale("en")
afterEach(cleanup)
beforeEach(() => {
  engine.approvals.closedTasks.mockResolvedValue([])
  engine.approvals.expired.mockResolvedValue([])
  engine.approvals.diary.mockResolvedValue([])
  engine.approvals.decide.mockResolvedValue(undefined)
  engine.workspaces.routines.mockResolvedValue([])
})

const base = { agents: [agent("a1", "Ana")], chats: [chat("c1", "Plan")] }

test("with nothing waiting it says so", async () => {
  render(<Shell data={base}><Inbox /></Shell>)
  expect(await screen.findByText("Nothing pending")).toBeTruthy()
})

test("until the lists arrive it shows a spinner, never an empty state", () => {
  render(<Shell data={{ ...base, loaded: false }}><Inbox /></Shell>)
  expect(screen.getByRole("status", { name: "Loading" })).toBeTruthy()
  expect(screen.queryByText("Nothing pending")).toBeNull()
})

test("when the engine did not answer it says why and tries again", () => {
  const reload = vi.fn()
  render(<Shell data={{ ...base, loaded: false, failed: "no engine", reload }}><Inbox /></Shell>)
  expect(screen.getByRole("alert").textContent).toContain("no engine")
  fireEvent.click(screen.getByRole("button", { name: "Try again" }))
  expect(reload).toHaveBeenCalledTimes(1)
})

test("a raw HTTP failure is not shown to the person", () => {
  render(<Shell data={{ ...base, loaded: false, failed: "503 Service Unavailable: service unavailable" }}><Inbox /></Shell>)
  expect(screen.getByRole("alert").textContent).not.toMatch(/503|service unavailable/i)
})

test("a waiting request is a card; the longest wait leads and carries the solid Approve; deciding sends it", async () => {
  const older = approval("old", { createdAt: 1, summary: "Older" })
  const newer = approval("new", { createdAt: 2, summary: "Newer" })
  render(<Shell data={{ ...base, needsYou: [older, newer] }}><Inbox /></Shell>)
  const approves = await screen.findAllByRole("button", { name: "Approve" })
  expect(approves.map((b) => b.getAttribute("data-variant") === "primary")).toEqual([true, false])
  fireEvent.click(approves[0]!)
  expect(engine.approvals.decide).toHaveBeenCalledWith("old", "approved", undefined, undefined)
})

test("a decision the engine refuses is said", async () => {
  engine.approvals.decide.mockRejectedValue(new Error("already decided"))
  render(<Shell data={{ ...base, needsYou: [approval("a")] }}><Inbox /></Shell>)
  fireEvent.click(await screen.findByRole("button", { name: "Deny" }))
  expect((await screen.findByRole("alert")).textContent).toContain("already decided")
})

test("a task the agent finished is Your turn: review or mark it done", async () => {
  engine.approvals.closeTask.mockResolvedValue({})
  render(<Shell data={{ ...base, tasks: [task("t1")] }}><Inbox /></Shell>)
  expect(await screen.findByText("Task t1")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Mark as done" }))
  expect(engine.approvals.closeTask).toHaveBeenCalledWith("t1")
})

test("today's history has an unread dot until Mark all as read, and Unread hides the read ones", async () => {
  const closedAt = Date.now() - 1000
  engine.approvals.closedTasks.mockResolvedValue([task("d", { closed: "done", closedAt })])
  render(<Shell data={base}><Inbox /></Shell>)
  expect(await screen.findByText("Ana finished Task d")).toBeTruthy()
  expect(screen.getByRole("img", { name: "Unread" })).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Mark all as read" }))
  await waitFor(() => expect(screen.queryByRole("img", { name: "Unread" })).toBeNull())
  fireEvent.click(screen.getByRole("radio", { name: "Unread" }))
  expect(screen.queryByText("Ana finished Task d")).toBeNull()
})

test("500 history rows and 500 waiting cards mount only the ones in view", async () => {
  fakeViewport()
  const closedAt = Date.now() - 1000
  engine.approvals.closedTasks.mockResolvedValue(Array.from({ length: 500 }, (_, i) => task(`d${i}`, { closed: "done", closedAt: closedAt - i })))
  const needsYou = Array.from({ length: 500 }, (_, i) => approval(`w${i}`, { createdAt: 1000 + i, summary: `Ask ${i}` }))
  const { container } = render(<Shell data={{ ...base, needsYou }}><Inbox /></Shell>)
  await screen.findByText("Ana finished Task d0")
  const past = container.querySelectorAll("[role=list] [data-key]")
  expect(past.length).toBeGreaterThan(0)
  expect(past.length).toBeLessThan(60)
  const cards = container.querySelectorAll("[data-key^=w]")
  expect(cards.length).toBeGreaterThan(0)
  expect(cards.length).toBeLessThan(60)
  expect(container.querySelector('[data-key="w0"]')).toBeTruthy()
  expect(screen.queryByText("Ask 499")).toBeNull()
})

const asked = [approval("old", { createdAt: 1, summary: "Older" }), approval("new", { createdAt: 2, summary: "Newer" })]

test("?approval focuses and marks that request, which carries the solid Approve", async () => {
  render(<Shell data={{ ...base, needsYou: asked }} at="/inbox?approval=new"><Inbox /></Shell>)
  const card = await screen.findByRole("region", { name: "Newer" })
  await waitFor(() => expect(document.activeElement).toBe(card))
  expect(screen.getAllByRole("button", { name: "Approve" }).map((b) => b.getAttribute("data-variant") === "primary")).toEqual([false, true])
  expect(screen.queryByText(/already decided or expired/)).toBeNull()
})

test("?approval of a request already resolved says so, and the others stay", async () => {
  render(<Shell data={{ ...base, needsYou: asked }} at="/inbox?approval=nope"><Inbox /></Shell>)
  const note = await screen.findByText(/already decided or expired/)
  await waitFor(() => expect(document.activeElement).toBe(note.closest("[role=status]")))
  expect(screen.getAllByRole("button", { name: "Approve" })).toHaveLength(2)
})

test("until the lists arrive, a request asked for is not called resolved", () => {
  render(<Shell data={{ ...base, loaded: false }} at="/inbox?approval=nope"><Inbox /></Shell>)
  expect(screen.queryByText(/already decided or expired/)).toBeNull()
})

test("in a long list the request asked for is brought into view and focused", async () => {
  fakeViewport()
  Element.prototype.scrollBy = () => {}
  Element.prototype.scrollTo = () => {}
  const needsYou = Array.from({ length: 500 }, (_, i) => approval(`w${i}`, { createdAt: 1000 + i, summary: `Ask ${i}` }))
  render(<Shell data={{ ...base, needsYou }} at="/inbox?approval=w300"><Inbox /></Shell>)
  const card = await screen.findByRole("region", { name: "Ask 300" })
  await waitFor(() => expect(document.activeElement).toBe(card))
})

test("an incomplete review list offers a retry instead of an all-clear", () => {
  const retryReviews = vi.fn()
  render(<Shell data={{ ...base, retryReviews }}><Inbox /></Shell>)
  expect(screen.queryByText("Nothing pending")).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "Try again" }))
  expect(retryReviews).toHaveBeenCalledOnce()
})
