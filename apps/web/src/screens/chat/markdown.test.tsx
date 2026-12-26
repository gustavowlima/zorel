import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, expect, test, vi } from "vitest"
import { Markdown, MarkdownProvider, type MarkdownEnv } from "./markdown"

// jsdom measures no text, which Mermaid needs: its own drawing is checked in a browser.
vi.mock("../../components/viewers/mermaid", () => ({ drawMermaid: async (text: string) => (text === "pie" ? '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>' : Promise.reject(new Error("unknown"))) }))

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

test("a reference link and a footnote defined in a later block resolve", () => {
  const { container } = render(<Markdown text={"Read [the docs][1] and this[^n].\n\nMore text.\n\n[1]: https://docs.example\n[^n]: The note."} />)
  expect(container.textContent).not.toContain("[the docs][1]")
  expect(container.textContent).not.toContain("[^n]")
  expect(screen.getByText("the docs")).toBeTruthy()
  expect(container.textContent).toContain("The note.")
})

test("a nested fence stays one code block", () => {
  const { container } = render(<Markdown text={"````md\n```ts\nconst a = 1\n```\n````"} />)
  expect(container.querySelectorAll("pre")).toHaveLength(1)
  expect(container.querySelector("pre")?.textContent).toContain("```ts")
})

test("code blocks and tables scroll by keyboard: focusable named regions", () => {
  render(<Markdown text={"```\nlong\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |"} />)
  for (const region of screen.getAllByRole("region")) expect(region.tabIndex).toBe(0)
  expect(screen.getAllByRole("region")).toHaveLength(2)
})


const SVG = '<svg viewBox="0 0 24 12"><title>Two dots</title><script>alert(1)</script><circle cx="6" cy="6" r="4"/></svg>'

test("an SVG block is drawn as a picture, never as markup, with its code one click away", async () => {
  show("```xml\n" + SVG + "\n```")
  const img = (await screen.findByRole("img", { name: "Two dots" })) as HTMLImageElement
  expect(img.src).toMatch(/^data:image\/svg\+xml,/)
  expect(decodeURIComponent(img.src)).toContain('<svg width="24" height="12" xmlns="http://www.w3.org/2000/svg"')
  expect(document.querySelector("script, circle")).toBeNull()
  fireEvent.click(screen.getByRole("radio", { name: "Code" }))
  expect(screen.getByRole("region").textContent).toContain("<circle")
})

test("a drawing still being written, or one that is broken, shows its code", async () => {
  show("```svg\n" + SVG)
  expect(screen.getByRole("region").textContent).toContain("<circle")
  expect(screen.queryByRole("radio", { name: "Preview" })).toBeNull()
  cleanup()
  show("```svg\n<svg><g></svg>\n```")
  expect(await screen.findByText("This couldn't be drawn. Here is its code.")).toBeTruthy()
  expect(screen.getByRole("region").textContent).toContain("<g>")
})

test("a Mermaid block is drawn, and one it can't read shows its code", async () => {
  show("```mermaid\npie\n```")
  expect(await screen.findByRole("img", { name: "Diagram" })).toBeTruthy()
  cleanup()
  show("```mermaid\nnot a diagram\n```")
  expect(await screen.findByText("This couldn't be drawn. Here is its code.")).toBeTruthy()
})

test("a finished code block takes the editor's colours and keeps its text; one still being written stays plain", async () => {
  const { container, rerender } = render(<Markdown text={"```ts\nconst a = 1"} />)
  await new Promise((r) => setTimeout(r, 50))
  expect(container.querySelector("pre span")).toBeNull()
  rerender(<Markdown text={"```ts\nconst a = 1\n\nlet b = \"x\"\n```"} />)
  await waitFor(() => expect(container.querySelector("pre span[style]")).toBeTruthy(), { timeout: 8000 })
  expect(container.querySelector("pre")?.textContent).toBe('const a = 1\n\nlet b = "x"')
  expect(new Set([...container.querySelectorAll<HTMLElement>("pre span")].map((s) => s.style.color)).size).toBeGreaterThan(2)
})
