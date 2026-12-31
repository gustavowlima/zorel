import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { setPlatform } from "../../platform"
import { ContentView } from "./content-view"
import { PageFrame } from "./page-frame"
import { colLabel } from "@zorel/sheet-core"
import type { ViewerSource } from "./types"
import { fitScale, MAX_ZOOM, MIN_ZOOM, percent, stepZoom } from "./viewer-toolbar"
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
    ["pdf", true], ["csv", true], ["sheet", true], ["html", true], ["mermaid", false], ["math", false], ["unsupported", false]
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

test("zoom math steps by a quarter, clamps, and fits without enlarging", () => {
  expect(stepZoom(1, 1)).toBe(1.25)
  expect(stepZoom(1.25, -1)).toBe(1)
  expect(stepZoom(MAX_ZOOM, 1)).toBe(MAX_ZOOM)
  expect(stepZoom(MIN_ZOOM, -1)).toBe(MIN_ZOOM)
  expect(percent(0.333)).toBe(33)
  expect(fitScale({ width: 2000, height: 1000 }, { width: 500, height: 500 })).toBe(0.25)
  expect(fitScale({ width: 100, height: 100 }, { width: 500, height: 500 })).toBe(1)
  expect(fitScale({ width: 100, height: 100 }, { width: 300, height: 500 }, 4)).toBe(3)
})

test("the image toolbar and keys zoom; 100% and Fit are one press away", async () => {
  render(<ContentView source={source("logo.png")} size={2048} />)
  const img = await screen.findByAltText("logo.png")
  expect(screen.getByText("2 kB", { exact: false })).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "100%" }))
  expect(screen.getByText("100%", { selector: "output" })).toBeTruthy()
  expect(img.className).not.toContain("object-contain")
  fireEvent.keyDown(screen.getByRole("group", { name: "logo.png" }), { key: "=", metaKey: true })
  expect(screen.getByText("125%")).toBeTruthy()
  fireEvent.keyDown(screen.getByRole("group", { name: "logo.png" }), { key: "0", ctrlKey: true })
  expect(img.className).toContain("object-contain")
})

test("a pdf is an object of the right type with a download fallback", async () => {
  const { container } = render(<ContentView source={source("doc.pdf")} />)
  await waitFor(() => expect(container.querySelector('object[type="application/pdf"]')?.getAttribute("data")).toBe("blob:x"))
  expect(screen.getByRole("button", { name: /download|baixar/i })).toBeTruthy()
})

const PAGE = "<h1>Hi</h1><script>1</script>"
const onWeb = () => {
  const before = setPlatform({ kind: "web", call: () => Promise.reject(new Error("no calls")), openChannel: () => ({ id: Promise.reject(new Error("no channel")), mute() {} }), supports: () => false })
  return () => setPlatform(before)
}

test("html where pages do not run: a script-less sandbox that says so, with the source one toggle away", async () => {
  const { container } = render(<ContentView source={source("p.html", { text: async () => PAGE })} />)
  await waitFor(() => expect(container.querySelector("iframe")).toBeTruthy())
  const frame = container.querySelector("iframe")
  expect(frame?.getAttribute("sandbox")).toBe("")
  expect(frame?.getAttribute("srcdoc")).toBe(PAGE)
  expect(screen.getByRole("status")).toBeTruthy()
  fireEvent.click(screen.getByRole("radio", { name: /source|código/i }))
  expect((await screen.findByRole("region", { name: "p.html" })).textContent).toBe(PAGE)
})

test("html in the browser runs apart from the app: handed over once, its height kept in bounds, its links asked about", async () => {
  const restore = onWeb()
  try {
    const { container } = render(<PageFrame name="Loan" html={PAGE} fit={{ min: 120, max: 520 }} />)
    const frame = container.querySelector("iframe")!
    expect(frame.getAttribute("sandbox")).toBe("allow-scripts allow-forms")
    expect(frame.getAttribute("src")).toBe("/page-frame.html")
    const post = vi.spyOn(frame.contentWindow!, "postMessage").mockImplementation(() => {})
    fireEvent.load(frame)
    fireEvent.load(frame) // writing the page fires it again
    expect(post).toHaveBeenCalledTimes(1)
    const sent = post.mock.calls[0]![0] as string
    expect(sent.indexOf("Content-Security-Policy")).toBeLessThan(sent.indexOf("<script>")) // the policy comes before anything runs
    expect(sent.endsWith(PAGE)).toBe(true)
    const say = (data: unknown, from: MessageEventSource | null = frame.contentWindow) => act(() => void window.dispatchEvent(new MessageEvent("message", { data, source: from })))
    say({ zorel: "height", height: 300.2 })
    expect(frame.style.height).toBe("301px")
    say({ zorel: "height", height: 9000 })
    expect(frame.style.height).toBe("520px")
    say({ zorel: "height", height: 200 }, window) // not from the page
    expect(frame.style.height).toBe("520px")
    say({ zorel: "link", href: "javascript:alert(1)" })
    expect(screen.queryByRole("dialog")).toBeNull()
    const open = vi.spyOn(window, "open").mockReturnValue(null)
    say({ zorel: "link", href: "https://example.com/a" })
    const ask = await screen.findByRole("dialog")
    expect(ask.textContent).toContain("https://example.com/a")
    expect(open).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole("button", { name: /open link|abrir link/i }))
    expect(open).toHaveBeenCalledWith("https://example.com/a", "_blank", "noopener,noreferrer")
  } finally {
    restore()
  }
})

test("a failed read shows its reason beside Try again", async () => {
  render(<ContentView source={source("a.png", { bytes: async () => { throw new Error("disk gone") } })} />)
  expect(await screen.findByText("disk gone")).toBeTruthy()
  expect(screen.getByRole("button", { name: /try again|tentar de novo/i })).toBeTruthy()
})
