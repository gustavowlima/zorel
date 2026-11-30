import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, expect, test, vi } from "vitest"
import { Markdown, MarkdownProvider, type MarkdownEnv } from "./markdown"

afterEach(cleanup)

const env = (over: Partial<MarkdownEnv> = {}): MarkdownEnv => ({
  people: new Map([["rex", { id: "a2", name: "Rex", color: null, position: 1 }]]),
  titles: new Map([["child-1", "Plan: write the summary"]]),
  openAgent: vi.fn(),
  openTask: vi.fn(),
  ...over
})
const show = (text: string, e = env()) => (render(<MarkdownProvider value={e}><Markdown text={text} /></MarkdownProvider>), e)

test("a mention of a known agent is a chip that opens the agent; an unknown one stays text", () => {
  const e = show("Ask @rex or @nobody")
  fireEvent.click(screen.getByRole("button", { name: /Rex/ }))
  expect(e.openAgent).toHaveBeenCalledWith("a2")
  expect(screen.getByText(/@nobody/)).toBeTruthy()
})

test("a link to a task is a chip named after its task that opens it", () => {
  const e = show("[Open the task](#/chat/child-1)")
  fireEvent.click(screen.getByRole("button", { name: /Task: write the summary/ }))
  expect(e.openTask).toHaveBeenCalledWith("child-1")
})

test("a code block names its language and copies its text as it is", async () => {
  const write = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: write } })
  show("```rust\nfn main() {}\n```")
  expect(screen.getByText("rust")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Copy" }))
  expect(write).toHaveBeenCalledWith("fn main() {}")
})

test("an image shows its alt text and never its source; a link that is not web or mail stays text; raw HTML never renders", () => {
  show("![a cat](https://x.test/cat.png) [bad](javascript:alert(1)) <script>x</script>")
  expect(screen.getByText("a cat")).toBeTruthy()
  expect(document.querySelector("img")).toBeNull()
  expect(document.querySelector("a")).toBeNull()
  expect(document.querySelector("script")).toBeNull()
})
