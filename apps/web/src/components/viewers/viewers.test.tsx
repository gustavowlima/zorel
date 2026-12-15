import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { ContentView } from "./content-view"
import { colLabel } from "@zorel/sheet-core"
import type { ViewerSource } from "./types"
import { VIEWERS } from "./viewer-registry"
import { kindOfFile, type ContentKind } from "@zorel/client"
import { fakeViewport } from "../virtual-test-layout"

beforeEach(() => {
  fakeViewport()
  URL.createObjectURL = vi.fn(() => "blob:x")
  URL.revokeObjectURL = vi.fn()
})
afterEach(cleanup)

const source = (name: string, over: Partial<ViewerSource> = {}): ViewerSource => ({ key: name, name, mime: kindOfFile(name).rule.mime, bytes: async () => new ArrayBuffer(4), ...over })

test("the table: every kind a file can have is either a viewer or an explicit gap", () => {
  const kinds: ContentKind[] = ["text", "code", "markdown", "image", "audio", "video", "pdf", "csv", "sheet", "html", "mermaid", "math", "unsupported"]
  expect(kinds.map((k) => [k, VIEWERS[k] !== undefined])).toEqual([
    ["text", true], ["code", true], ["markdown", true], ["image", true], ["audio", true], ["video", true],
    ["pdf", false], ["csv", true], ["sheet", true], ["html", true], ["mermaid", false], ["math", false], ["unsupported", false]
  ])
})

test("a picture shows with its file name as alt; the object URL is released on unmount", async () => {
  const { unmount } = render(<ContentView source={source("logo.png")} />)
  const img = await screen.findByAltText("logo.png")
  expect(img.getAttribute("src")).toBe("blob:x")
  // Fitted whole inside the host, with a small corner (never the pill radius that masked it).
  expect(img.className).toContain("object-contain")
  expect(img.className).not.toContain("rounded-control")
  unmount()
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:x")
})

test("audio and video get native controls", async () => {
  const { container } = render(<ContentView source={source("clip.mp4")} />)
  await waitFor(() => expect(container.querySelector("video[controls]")).toBeTruthy())
})

test("unsupported and too large kinds say so and offer Open in app", () => {
  const open = vi.fn()
  render(<ContentView source={source("archive.zip", { openInApp: open })} />)
  fireEvent.click(screen.getByRole("button", { name: /open in app|abrir no app/i }))
  expect(open).toHaveBeenCalled()
  cleanup()
  render(<ContentView source={source("huge.png")} size={50 * 1024 * 1024} />)
  expect(screen.getByText(/too large|grande demais/i)).toBeTruthy()
})

test("text without an editor is read-only and focusable; with one, the editor stands in", async () => {
  render(<ContentView source={source("a.ts", { text: async () => "const a = 1" })} />)
  expect((await screen.findByRole("region", { name: "a.ts" })).textContent).toBe("const a = 1")
  cleanup()
  render(<ContentView source={source("a.ts")} text="x" editor={<textarea aria-label="editor" />} />)
  expect(screen.getByLabelText("editor")).toBeTruthy()
})

test("markdown renders, and a host with an editor can switch to the source", async () => {
  render(<ContentView source={source("n.md")} text="# Title" editor={<textarea aria-label="editor" />} />)
  expect((await screen.findByRole("heading", { name: "Title" })).tagName).toBe("H1")
  fireEvent.click(screen.getByRole("radio", { name: /source|código/i }))
  expect(screen.getByLabelText("editor")).toBeTruthy()
})

test("a sheet shows tabs, headers and the cut line; switching tabs changes the grid", async () => {
  const sheet = async () => ({
    truncatedTabs: false,
    tabs: [
      { name: "One", rows: [["a", "b"], ["1", "2"]], truncatedRows: true, truncatedCols: false },
      { name: "Two", rows: [["x"]], truncatedRows: false, truncatedCols: false }
    ]
  })
  render(<ContentView source={source("t.xlsx", { sheet })} />)
  expect(await screen.findByRole("grid", { name: /One/ })).toBeTruthy()
  expect(screen.getAllByRole("columnheader").map((c) => c.textContent)).toEqual(["", "A", "B"])
  expect(screen.getByRole("status").textContent).toMatch(/2000/)
  fireEvent.click(screen.getByRole("tab", { name: "Two" }))
  expect(await screen.findByRole("grid", { name: /Two/ })).toBeTruthy()
})

test("a sheet the engine cannot read shows the failed state with Try again", async () => {
  const sheet = vi.fn().mockRejectedValueOnce(new Error("422")).mockResolvedValue({ truncatedTabs: false, tabs: [{ name: "S", rows: [["ok"]], truncatedRows: false, truncatedCols: false }] })
  render(<ContentView source={source("t.csv", { sheet })} />)
  fireEvent.click(await screen.findByRole("button", { name: /try again|tentar de novo/i }))
  expect(await screen.findByText("ok")).toBeTruthy()
})

test("column letters", () => {
  expect([0, 25, 26, 27, 51, 52, 701, 702].map(colLabel)).toEqual(["A", "Z", "AA", "AB", "AZ", "BA", "ZZ", "AAA"])
})
