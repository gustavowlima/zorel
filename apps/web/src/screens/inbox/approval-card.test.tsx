import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { setLocale } from "@zorel/i18n"
import { afterEach, expect, test, vi } from "vitest"
import { agent, approval, chat, Shell } from "../../shell/test-support"
import { ApprovalCard, WaitingCard } from "./approval-card"

setLocale("en")
afterEach(cleanup)
const data = { agents: [agent("a1", "Ana")], chats: [chat("c1", "Plan")] }
const show = (a: ReturnType<typeof approval>, extra: Partial<Parameters<typeof ApprovalCard>[0]> = {}) => {
  const onDecide = vi.fn()
  render(<Shell data={data}><ApprovalCard approval={a} agents={data.agents} onDecide={onDecide} {...extra} /></Shell>)
  return onDecide
}

test("Approve is the solid button only on the card in focus, and Deny and Approve send their outcome", () => {
  const onDecide = show(approval("ap1"))
  expect(screen.getByRole("button", { name: "Approve" }).getAttribute("data-variant")).toBe("primary")
  fireEvent.click(screen.getByRole("button", { name: "Deny" }))
  fireEvent.click(screen.getByRole("button", { name: "Approve" }))
  expect(onDecide.mock.calls).toEqual([["ap1", "denied"], ["ap1", "approved"]])
  cleanup()
  show(approval("ap2"), { focus: false })
  expect(screen.getByRole("button", { name: "Approve" }).getAttribute("data-variant")).not.toBe("primary")
})

test("Always allow shows only when the request can be allowed for good", () => {
  show(approval("ap1"))
  expect(screen.queryByRole("button", { name: "More actions" })).toBeNull()
  cleanup()
  const onDecide = show(approval("ap2", { alwaysKey: "k" }))
  fireEvent.click(screen.getByRole("button", { name: "More actions" }))
  fireEvent.click(screen.getByRole("menuitem", { name: "Always allow" }))
  expect(onDecide).toHaveBeenCalledWith("ap2", "always")
})

test("a command shows whole, anything else as its fields", () => {
  show(approval("c", { kind: "command", args: "cargo test --all", summary: "x" }))
  expect(screen.getByText("cargo test --all")).toBeTruthy()
  cleanup()
  show(approval("long", { kind: "command", args: `${"x".repeat(3000)}; rm -rf /`, summary: "x" }))
  expect(screen.getByText(/rm -rf \/$/)).toBeTruthy() // the end of a long one is there too
  cleanup()
  show(approval("t", { args: '{"to":"ana@example.com"}' }))
  expect(screen.getByText("ana@example.com")).toBeTruthy()
  expect(screen.queryByText(/[{}]/)).toBeNull()
})

test("a yes says what it does, and its button the server's verb", () => {
  show(approval("w", { title: { key: "approval.titles.command" }, consequence: { key: "approval.consequences.command" }, actionLabel: { key: "approval.actions.run" }, kind: "command", args: "ls" }))
  expect(screen.getByText(/^Wants to /)).toBeTruthy()
  expect(screen.getByText(/^If you approve, /)).toBeTruthy()
  expect(screen.getByRole("button", { name: "Run" })).toBeTruthy()
})

test("Ask for a change says no with the words of what should change; a routine's step, which nobody would hear, has none", () => {
  const onDecide = show(approval("c", { turnId: "t1" }))
  fireEvent.click(screen.getByRole("button", { name: "Ask for a change" }))
  expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(true)
  fireEvent.change(screen.getByLabelText("What should change?"), { target: { value: " Use the other subject " } })
  fireEvent.click(screen.getByRole("button", { name: "Send" }))
  expect(onDecide.mock.calls).toEqual([["c", "denied", "Use the other subject"]])
  cleanup()
  show(approval("r", { turnId: null, runStepId: "s1" }))
  expect(screen.queryByRole("button", { name: "Ask for a change" })).toBeNull()
})

test("a service to connect is named, an address by its host, with the agent's reason", () => {
  const onDecide = show(approval("s", { tool: "zorel_connect", summary: "https://demo.acme.com/mcp", args: "To read the calendar" }))
  expect(screen.getByText("Needs demo.acme.com to go on")).toBeTruthy()
  expect(screen.getByText("To read the calendar")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Ignore" }))
  fireEvent.click(screen.getByRole("button", { name: "Connect" }))
  expect(onDecide.mock.calls).toEqual([["s", "denied"], ["s", "approved"]])
})

test("a question is answered by an option or by typing; an empty answer cannot be sent; Skip denies", () => {
  const q = approval("q", { kind: "question", summary: "Which folder?", args: '{"options":["src","docs"]}' })
  const onDecide = show(q)
  expect(screen.getByRole("region", { name: "Ana asks you" })).toBeTruthy()
  const send = screen.getByRole("button", { name: "Send" })
  expect((send as HTMLButtonElement).disabled).toBe(true)
  fireEvent.click(screen.getByRole("radio", { name: "docs" }))
  expect((screen.getByRole("radio", { name: "docs" }) as HTMLInputElement).checked).toBe(true)
  fireEvent.click(send)
  expect(onDecide).toHaveBeenLastCalledWith("q", "approved", "docs")
  fireEvent.change(screen.getByLabelText("Your answer"), { target: { value: "  lib  " } })
  fireEvent.click(screen.getByRole("button", { name: "Send" }))
  expect(onDecide).toHaveBeenLastCalledWith("q", "approved", "lib")
  fireEvent.click(screen.getByRole("button", { name: "Skip" }))
  expect(onDecide).toHaveBeenLastCalledWith("q", "denied")
})

test("a question's options are one native radio group (one Tab stop, the arrows move the choice)", () => {
  show(approval("q", { kind: "question", summary: "Which folder?", args: '{"options":["src","docs"]}' }))
  const [src, docs] = screen.getAllByRole("radio") as HTMLInputElement[]
  expect([src!.type, src!.name === docs!.name && src!.name !== ""]).toEqual(["radio", true])
})

test("a question's draft can live with the caller: it comes back after the card is unmounted", () => {
  const q = approval("q", { kind: "question", summary: "Which folder?", args: '{"options":["src","docs"]}' })
  const onDraft = vi.fn()
  const { unmount } = render(<Shell data={data}><ApprovalCard approval={q} agents={data.agents} onDecide={vi.fn()} draft={{ picked: null, typed: "" }} onDraft={onDraft} /></Shell>)
  fireEvent.click(screen.getByRole("radio", { name: "docs" }))
  expect(onDraft).toHaveBeenLastCalledWith({ picked: "docs", typed: "" })
  unmount()
  render(<Shell data={data}><ApprovalCard approval={q} agents={data.agents} onDecide={vi.fn()} draft={{ picked: null, typed: "my own" }} onDraft={onDraft} /></Shell>)
  expect((screen.getByLabelText("Your answer") as HTMLInputElement).value).toBe("my own")
})

test("an Ask me step is edited first, then approved with its text", () => {
  const onDecide = show(approval("s", { kind: "question", runStepId: "step-1", args: "Send it to Ana" }))
  expect(screen.getByText("Send it to Ana")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Edit the text first" }))
  const box = screen.getByLabelText("Edit the text first") as HTMLTextAreaElement
  expect(box.value).toBe("Send it to Ana")
  fireEvent.change(box, { target: { value: "Send it to Bia" } })
  fireEvent.click(screen.getByRole("button", { name: "Approve with this text" }))
  expect(onDecide).toHaveBeenCalledWith("s", "approved", "Send it to Bia")
})

test("with Open the chat the card says where it came from and opens it", () => {
  const onOpenChat = vi.fn()
  render(<Shell data={data}><WaitingCard approval={approval("ap1")} onDecide={vi.fn()} onOpenChat={onOpenChat} /></Shell>)
  expect(screen.getByText(/in chat Plan/)).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Open the chat" }))
  expect(onOpenChat).toHaveBeenCalledWith("c1")
})

test("a card says what the reviewer decided, as the server recorded it, and says so when there was no verdict", () => {
  const data2 = { agents: [agent("a1", "Ana"), agent("a2", "Rex")], chats: [chat("c1", "Plan")] }
  const draw = (verdict: "approved" | "changes_requested" | "blocked" | null) =>
    render(<Shell data={data2}><ApprovalCard agents={data2.agents} approval={approval("ap1", { review: { by: "a2", verdict, round: 2, at: 1 } })} onDecide={vi.fn()} /></Shell>)
  draw("approved")
  expect(screen.getByText("Reviewed by Rex: approved")).toBeTruthy()
  cleanup()
  draw("changes_requested")
  expect(screen.getByText("Reviewed by Rex: changes requested")).toBeTruthy()
  cleanup()
  draw(null)
  expect(screen.getByText("Review by Rex: no verdict, not approved")).toBeTruthy()
})

test("an answer of one's own is the last line of the options, and takes the choice from them", () => {
  const onDecide = show(approval("q1", { kind: "question", summary: "Which port?", args: '{"options":["3000","8080"]}' }))
  fireEvent.click(screen.getByRole("radio", { name: "3000" }))
  const own = screen.getByRole("textbox")
  expect(own.closest("label")!.parentElement).toBe(screen.getByRole("radiogroup").parentElement)
  fireEvent.change(own, { target: { value: "5000" } })
  expect(screen.getAllByRole<HTMLInputElement>("radio").some((r) => r.checked)).toBe(false)
  fireEvent.keyDown(own, { key: "Enter" })
  expect(onDecide).toHaveBeenCalledWith("q1", "approved", "5000")
})
