import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

const engineMock = vi.hoisted(() => ({
  composer: {
    commands: vi.fn(async () => [{ name: "review", description: "Review the diff", argumentHint: null }]),
    models: vi.fn(async () => [{ id: "anthropic/claude", provider: "anthropic", kind: "api", available: true, hint: "" }]),
    accounts: vi.fn(async () => []),
    send: vi.fn(async () => ({ turnId: "t1" })),
    steer: vi.fn(async () => ({ joined: true })),
    interrupt: vi.fn(async () => undefined),
    patchChat: vi.fn(async () => ({})),
    consolidate: vi.fn(async () => ({}))
  },
  changes: () => () => {}
}))
vi.mock("../../../engine", () => ({ engine: engineMock }))
vi.mock("./upload", () => ({ uploadFile: vi.fn(async (_chat: string, file: File) => `att-${file.name}`) }))

import { Composer, type ComposerProps } from "./index"

const agents = [
  { id: "a1", name: "Atlas", model: "claude-cli/sonnet", projectId: null },
  { id: "n1", name: "Nova", model: "claude-cli/sonnet", projectId: null }
]
const chat = { id: "c1", agentIds: ["a1"], projectId: null, model: "claude-cli/sonnet", modelPinned: true, accountId: null, effort: null }
const props = (over: Partial<ComposerProps> = {}): ComposerProps => ({ chat, agents, teams: [], busy: false, ...over })
const box = () => screen.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement
const type = (text: string) => fireEvent.change(box(), { target: { value: text, selectionStart: text.length } })
const enter = () => fireEvent.keyDown(box(), { key: "Enter" })

beforeEach(() => {
  localStorage.clear()
  for (const f of Object.values(engineMock.composer)) f.mockClear()
})
afterEach(cleanup)

test("a message goes to the chat with a fresh client id and the box clears", async () => {
  render(<Composer {...props()} />)
  type("hello")
  enter()
  await waitFor(() => expect(engineMock.composer.send).toHaveBeenCalledOnce())
  const call = (engineMock.composer.send.mock.calls[0] as unknown as [Record<string, unknown>])[0]
  expect(call).toMatchObject({ chatId: "c1", text: "hello", attachmentIds: [] })
  expect(String(call.clientId).length).toBeGreaterThanOrEqual(8)
  expect(box().value).toBe("")
})

test("a mention of someone outside the chat adds them before the message goes", async () => {
  render(<Composer {...props()} />)
  type("oi @nova please")
  enter()
  await waitFor(() => expect(engineMock.composer.send).toHaveBeenCalled())
  expect(engineMock.composer.patchChat).toHaveBeenCalledWith("c1", { agentIds: ["a1", "n1"] })
})

test("files are uploaded first and their ids travel with the message", async () => {
  render(<Composer {...props()} />)
  fireEvent.change(screen.getByTestId("composer-file-input"), { target: { files: [new File(["x"], "p.png")] } })
  type("see")
  enter()
  await waitFor(() => expect(engineMock.composer.send).toHaveBeenCalled())
  expect(engineMock.composer.send).toHaveBeenCalledWith(expect.objectContaining({ attachmentIds: ["att-p.png"] }))
})

test("a send the engine refuses puts the text back with why", async () => {
  engineMock.composer.send.mockRejectedValueOnce(new Error("boom"))
  vi.spyOn(console, "error").mockImplementation(() => {})
  render(<Composer {...props()} />)
  type("hello")
  enter()
  await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("The message wasn't sent. It's back in the box."))
  expect(box().value).toBe("hello")
})

test("while a reply runs a message joins the queue, which can be edited, and goes on once the chat is free", async () => {
  const { rerender } = render(<Composer {...props({ busy: true, repliesAhead: 1 })} />)
  type("later")
  enter()
  expect(engineMock.composer.send).not.toHaveBeenCalled()
  expect(screen.getByText("later")).toBeTruthy()
  expect(screen.getByText("1 reply ahead")).toBeTruthy()
  expect(JSON.parse(localStorage.getItem("zorel.queue.c1")!)).toEqual(["later"])
  rerender(<Composer {...props({ busy: false })} />)
  await waitFor(() => expect(engineMock.composer.send).toHaveBeenCalledWith(expect.objectContaining({ text: "later" })))
  expect(localStorage.getItem("zorel.queue.c1")).toBeNull()
})

test("Edit brings a queued message back to the box, Remove drops it", () => {
  render(<Composer {...props({ busy: true })} />)
  type("one")
  enter()
  type("two")
  enter()
  fireEvent.click(screen.getAllByRole("button", { name: "Edit" })[0]!)
  expect(box().value).toBe("one")
  fireEvent.click(screen.getByRole("button", { name: "Remove" }))
  expect(screen.queryByText("two")).toBeNull()
})

test("Send now steers the running reply and says what happened; Stop interrupts the chat", async () => {
  render(<Composer {...props({ busy: true })} />)
  type("now")
  enter()
  fireEvent.click(screen.getByRole("button", { name: /Send now/ }))
  await waitFor(() => expect(engineMock.composer.steer).toHaveBeenCalledWith("c1", "now", []))
  await waitFor(() => expect(screen.getByText("Sent to the running reply")).toBeTruthy())
  fireEvent.click(screen.getByRole("button", { name: "Stop" }))
  expect(engineMock.composer.interrupt).toHaveBeenCalledWith("c1")
})

test("each chat keeps its own draft", () => {
  const { rerender } = render(<Composer {...props()} />)
  type("half a thought")
  rerender(<Composer {...props({ chat: { ...chat, id: "c2" } })} />)
  expect(box().value).toBe("")
  rerender(<Composer {...props()} />)
  expect(box().value).toBe("half a thought")
})

test("a chat with nobody to answer asks to add an agent instead of showing the box", () => {
  const add = vi.fn()
  render(<Composer {...props({ needsAgent: true, onAddAgent: add })} />)
  expect(screen.queryByRole("textbox")).toBeNull()
  expect(screen.getByText("Pick who continues this chat first.")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Add agent" }))
  expect(add).toHaveBeenCalled()
})

test("the placeholder names who answers", () => {
  render(<Composer {...props({ replyName: "Ana" })} />)
  expect(box().placeholder).toBe("Reply to Ana…")
})

test("the engine's slash commands are offered after Zorel's own", async () => {
  render(<Composer {...props()} />)
  await act(async () => {})
  type("/")
  expect(screen.getAllByRole("option").map((o) => o.textContent)).toContain("/reviewReview the diff")
})

test("a queued message that fails parks the queue instead of resending, and Send now tries again with the same id", async () => {
  engineMock.composer.send.mockRejectedValueOnce(new Error("lost")).mockRejectedValueOnce(new Error("lost"))
  vi.spyOn(console, "error").mockImplementation(() => {})
  const { rerender } = render(<Composer {...props({ busy: true })} />)
  type("later")
  enter()
  rerender(<Composer {...props()} />)
  await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Send now to try again"))
  await act(async () => new Promise((done) => setTimeout(done, 50)))
  expect(engineMock.composer.send).toHaveBeenCalledTimes(1)
  // Coming back to the chat reads the queue again: one try, then parked again.
  cleanup()
  render(<Composer {...props()} />)
  await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy())
  expect(engineMock.composer.send).toHaveBeenCalledTimes(2)
  fireEvent.click(screen.getByRole("button", { name: /Send now/ }))
  await waitFor(() => expect(localStorage.getItem("zorel.queue.c1")).toBeNull())
  const ids = (engineMock.composer.send.mock.calls as unknown as [{ clientId: string }][]).map(([sent]) => sent.clientId)
  expect(ids).toEqual([ids[0], ids[0], ids[0]])
})

test("nothing leaves before the chat's state arrives: a reply may still be running", async () => {
  localStorage.setItem("zorel.queue.c1", JSON.stringify(["waiting"]))
  const { rerender } = render(<Composer {...props({ ready: false })} />)
  type("and this")
  enter()
  await act(async () => {})
  expect(engineMock.composer.send).not.toHaveBeenCalled()
  rerender(<Composer {...props({ ready: true, busy: true })} />)
  expect(engineMock.composer.send).not.toHaveBeenCalled()
  rerender(<Composer {...props({ ready: true })} />)
  await waitFor(() => expect(engineMock.composer.send).toHaveBeenCalledWith(expect.objectContaining({ text: "waiting" })))
})

test("a send that fails after leaving the chat comes back to it, ahead of what was written since, files too", async () => {
  let refuse = (_: Error) => {}
  engineMock.composer.send.mockImplementationOnce(() => new Promise((_, no) => (refuse = no)))
  vi.spyOn(console, "error").mockImplementation(() => {})
  const { rerender } = render(<Composer {...props({ chat: { ...chat, id: "c3" } })} />)
  fireEvent.change(screen.getByTestId("composer-file-input"), { target: { files: [new File(["x"], "a.txt")] } })
  type("first")
  enter()
  await waitFor(() => expect(engineMock.composer.send).toHaveBeenCalled())
  type("second")
  rerender(<Composer {...props({ chat: { ...chat, id: "c4" } })} />)
  await act(async () => refuse(new Error("boom")))
  expect(box().value).toBe("")
  rerender(<Composer {...props({ chat: { ...chat, id: "c3" } })} />)
  expect(box().value).toBe("first\n\nsecond")
  expect(screen.getByText("a.txt")).toBeTruthy()
  expect(screen.getByRole("alert").textContent).toContain("wasn't sent")
})
