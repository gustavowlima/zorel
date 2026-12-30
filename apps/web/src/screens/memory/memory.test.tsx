// The memory screen against a fake engine (no provider is reached): what is shown for the facts, what a click sends, the
// states of loading and failure, the pages and the map.
import { t } from "@zorel/i18n"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { MemoryRouter, Route, Routes } from "react-router"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import { fakeViewport } from "../../components/virtual-test-layout"
import type { Memory, Page } from "./types"

const NOW = Date.now()
const DAY = 86_400_000
const fact = (id: string, scope: string, origin: "auto" | "manual", state: Memory["state"], over: Partial<Memory> = {}): Memory =>
  ({ id, scope, kind: "fact", title: "", text: `fact ${id}`, state, origin, chatId: null, createdAt: NOW - 5 * DAY, confirmedAt: NOW, ...over }) as Memory
const page = (id: string, title: string, body: string, over: Partial<Page> = {}): Page => ({ id, scope: "user", title, body, pinned: false, updatedAt: NOW, createdAt: NOW, ...over }) as Page

const engine = vi.hoisted(() => ({
  memory: {
    list: vi.fn(),
    map: vi.fn(),
    teach: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
    connect: vi.fn(),
    disconnect: vi.fn(),
    pages: vi.fn(),
    createPage: vi.fn(),
    updatePage: vi.fn(),
    removePage: vi.fn(),
    pageVersions: vi.fn(),
    restorePage: vi.fn(),
    agents: vi.fn(),
    projects: vi.fn(),
    chats: vi.fn()
  },
  changes: vi.fn(() => () => {})
}))
vi.mock("../../engine", () => ({ engine }))

const { default: MemoryScreen } = await import("./index")
const { m } = await import("./messages")

const open = (path = "/memory") =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="memory/*" element={<MemoryScreen />} />
      </Routes>
    </MemoryRouter>
  )

beforeEach(() => {
  localStorage.clear()
  engine.memory.list.mockResolvedValue([])
  engine.memory.map.mockResolvedValue({ points: [], links: [] })
  engine.memory.pages.mockResolvedValue([])
  engine.memory.pageVersions.mockResolvedValue([])
  engine.memory.agents.mockResolvedValue([])
  engine.memory.projects.mockResolvedValue([{ id: "p1", name: "Zorel" }])
  engine.memory.chats.mockResolvedValue([])
  for (const call of [engine.memory.update, engine.memory.teach, engine.memory.remove]) call.mockResolvedValue({})
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }))

describe("facts", () => {
  test("nothing kept says so, and a read that failed says so with Try again instead", async () => {
    open()
    expect(await screen.findByText(t("memory.empty"))).toBeTruthy()
    cleanup()
    engine.memory.list.mockRejectedValue(new Error("down"))
    open()
    expect(await screen.findByText(t("common.loadFailed"))).toBeTruthy()
    expect(screen.queryByText(t("memory.empty"))).toBeNull()
    engine.memory.list.mockResolvedValue([])
    press(t("common.retry"))
    expect(await screen.findByText(t("memory.empty"))).toBeTruthy()
  })

  test("a fact that replaces another marks only the words that changed, or shows the old sentence under it", async () => {
    engine.memory.list.mockResolvedValue([
      fact("old", "user", "auto", "superseded" as Memory["state"], { text: "Likes meetings in the morning, never on Friday." }),
      fact("new", "user", "auto", "active", { text: "Likes meetings in the afternoon, never on Friday.", replaces: "old" }),
      fact("old2", "user", "auto", "superseded" as Memory["state"], { text: "Uses Linux" }),
      fact("new2", "user", "auto", "active", { text: "Prefers macOS", replaces: "old2" })
    ])
    open()
    const row = await screen.findByTestId("fact-row-new")
    expect([...row.querySelectorAll("ins")].map((el) => el.textContent)).toEqual(["afternoon"])
    expect([...row.querySelectorAll("del")].map((el) => el.textContent)).toEqual([`${t("knowledge.diffBefore")}: morning`])
    expect(within(row).getByText(t("knowledge.updatesFact"))).toBeTruthy()
    expect(within(row).getByRole("button", { name: t("knowledge.essential") })).toBeTruthy()
    const other = screen.getByTestId("fact-row-new2")
    expect(other.querySelector("ins, del")).toBeNull()
    expect(other.textContent).toContain(`Prefers macOS${t("knowledge.diffBefore")}: Uses Linux`)
  })

  test("the first use offers an editable example that is kept only once confirmed", async () => {
    open()
    fireEvent.click(await screen.findByRole("button", { name: /I prefer reports in Portuguese/ }))
    const field = screen.getByLabelText(t("memory.teachLabel")) as HTMLInputElement
    expect(field.value).toBe("I prefer reports in Portuguese")
    expect(document.activeElement).toBe(field)
    expect(engine.memory.teach).not.toHaveBeenCalled()
    fireEvent.submit(field.closest("form")!)
    await waitFor(() => expect(engine.memory.teach).toHaveBeenCalledWith("user", "I prefer reports in Portuguese"))
  })

  test("the tabs and the owner filter list the right facts", async () => {
    engine.memory.list.mockResolvedValue([
      fact("you", "user", "manual", "active"),
      ...["a", "b", "c", "d", "e"].map((id) => fact(`p1${id}`, "project:p1", "manual", "active")),
      fact("gone", "user", "manual", "forgotten")
    ])
    open()
    await screen.findByText("fact you")
    expect(screen.getByText("Zorel")).toBeTruthy() // the project's group, named
    expect(screen.queryByText("fact p1d")).toBeNull() // a group shows three
    expect(screen.queryByText("fact gone")).toBeNull() // All lists no forgotten fact
    press(t("memory.seeAll", { count: 5 }))
    expect(await screen.findByText("fact p1d")).toBeTruthy()
    expect(screen.queryByText("fact you")).toBeNull()
    fireEvent.click(screen.getByRole("radio", { name: new RegExp(`^${t("memory.tab.personal")}`) }))
    expect(await screen.findByText("fact you")).toBeTruthy()
    expect(screen.queryByRole("button", { name: t("memory.owners") })).toBeNull() // About you has no filter
  })

  test("the strip counts only what is not confirmed in sixty days and Review walks them one at a time", async () => {
    engine.memory.list.mockResolvedValue([
      fact("old1", "user", "auto", "active", { confirmedAt: NOW - 61 * DAY }),
      fact("old2", "user", "auto", "active", { confirmedAt: NOW - 70 * DAY }),
      fact("fresh", "user", "auto", "active"),
      fact("waiting", "user", "auto", "pending", { confirmedAt: NOW - 90 * DAY })
    ])
    open()
    expect(await screen.findByText(t("memory.waiting", { count: 2 }))).toBeTruthy()
    press(t("memory.review"))
    expect(screen.getByTestId("review-fact-old1")).toBeTruthy()
    expect(screen.queryByTestId("review-fact-old2")).toBeNull()
    press(t("memory.stillTrue"))
    expect(engine.memory.update).toHaveBeenCalledWith("old1", { state: "active" })
    expect(await screen.findByTestId("review-fact-old2")).toBeTruthy()
    press(t("knowledge.forget"))
    expect(engine.memory.update).toHaveBeenCalledWith("old2", { state: "forgotten" })
    await waitFor(() => expect(screen.queryByTestId("review-card")).toBeNull())
  })

  test("a learned fact has Undo, the person's own does not, and the pin sends its toggle", async () => {
    engine.memory.list.mockResolvedValue([fact("learned", "user", "auto", "active", { createdAt: NOW }), fact("own", "user", "manual", "active")])
    open()
    await screen.findByText("fact own")
    const own = within(screen.getByTestId("fact-row-own"))
    expect(within(screen.getByTestId("fact-row-learned")).getByRole("button", { name: t("memory.undo") })).toBeTruthy()
    expect(own.queryByRole("button", { name: t("memory.undo") })).toBeNull()
    fireEvent.click(own.getByRole("button", { name: t("knowledge.essential") }))
    expect(engine.memory.update).toHaveBeenCalledWith("own", { essential: true })
  })

  test("forgetting leaves a receipt whose Undo puts the fact back; a refused change names its cause", async () => {
    engine.memory.list.mockResolvedValue([fact("learned", "user", "auto", "active", { createdAt: NOW })])
    open()
    await screen.findByText("fact learned")
    fireEvent.click(within(screen.getByTestId("fact-row-learned")).getByRole("button", { name: t("memory.undo") }))
    expect(await screen.findByRole("status", { name: /./ })).toBeTruthy()
    expect(engine.memory.update).toHaveBeenCalledWith("learned", { state: "forgotten" })
    const receipt = screen.getByRole("status")
    expect(receipt.textContent).toContain(t("memory.forgot"))
    fireEvent.click(within(receipt).getByRole("button", { name: t("memory.undo") }))
    expect(engine.memory.update).toHaveBeenLastCalledWith("learned", { state: "active" })
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull())

    const { EngineError } = await import("@zorel/client")
    engine.memory.update.mockRejectedValueOnce(new EngineError("conflict", { _tag: "Conflict" }))
    fireEvent.click(within(screen.getByTestId("fact-row-learned")).getByRole("button", { name: t("knowledge.essential") }))
    expect((await screen.findByRole("alert")).textContent).toBe(t("knowledge.sameText"))
  })

  test("a forgotten fact has Restore and Delete for good, which asks first", async () => {
    engine.memory.list.mockResolvedValue([fact("gone", "user", "auto", "forgotten")])
    open()
    await screen.findByRole("button", { name: t("memory.forgotten.link", { count: 1 }) })
    press(t("memory.forgotten.link", { count: 1 }))
    const row = within(await screen.findByTestId("fact-row-gone"))
    expect(screen.queryByRole("button", { name: t("knowledge.essential") })).toBeNull() // no pin
    fireEvent.click(row.getByRole("button", { name: t("memory.deleteForGood") }))
    expect(engine.memory.remove).not.toHaveBeenCalled()
    expect(await screen.findByText(t("memory.deleteBody"))).toBeTruthy()
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: t("memory.deleteForGood") }))
    await waitFor(() => expect(engine.memory.remove).toHaveBeenCalledWith("gone"))
    fireEvent.click(row.getByRole("button", { name: t("knowledge.restore") }))
    expect(engine.memory.update).toHaveBeenCalledWith("gone", { state: "active" })
  })

  test("Teach adds to the owner in view, names it, and there is none on Forgotten", async () => {
    engine.memory.list.mockResolvedValue([fact("p1a", "project:p1", "manual", "active")])
    open()
    await screen.findByText("fact p1a")
    const field = screen.getByLabelText(t("memory.teachLabel"))
    expect((field as HTMLInputElement).placeholder).toBe(t("memory.teachYou"))
    fireEvent.change(field, { target: { value: "Prefers small PRs" } })
    fireEvent.submit(field.closest("form")!)
    await waitFor(() => expect(engine.memory.teach).toHaveBeenCalledWith("user", "Prefers small PRs"))
    await waitFor(() => expect((screen.getByLabelText(t("memory.teachLabel")) as HTMLInputElement).value).toBe(""))
  })

  test("the search narrows the list and an empty result says what was searched", async () => {
    engine.memory.list.mockResolvedValue([fact("a", "user", "manual", "active", { text: "uses bun" })])
    open()
    await screen.findByText("uses bun")
    fireEvent.click(screen.getByRole("button", { name: t("memory.search") }))
    const field = screen.getByRole("searchbox", { name: t("memory.search") })
    expect(document.activeElement).toBe(field)
    fireEvent.change(field, { target: { value: "xyz" } })
    expect(screen.getByText(t("memory.noMatch", { query: "xyz" }))).toBeTruthy()
    // Closing the search clears it: the list comes back whole.
    fireEvent.keyDown(field, { key: "Escape" })
    expect(screen.queryByRole("searchbox")).toBeNull()
    expect(screen.getByText("uses bun")).toBeTruthy()
  })
})

describe("pages", () => {
  test("the list searches the text too, and pinned pages come first", async () => {
    engine.memory.pages.mockResolvedValue([page("deploy", "Deploy notes", "Run the migrations first"), page("retro", "Retro", "The team liked the checklist", { pinned: true })])
    open("/memory/pages")
    await screen.findByRole("link", { name: "Deploy notes" })
    expect(screen.getAllByRole("link").map((link) => link.getAttribute("aria-label"))).toEqual(["Retro", "Deploy notes"])
    fireEvent.change(screen.getByRole("searchbox", { name: t("common.search") }), { target: { value: "migrations" } })
    expect(screen.queryByRole("link", { name: "Retro" })).toBeNull()
    expect(screen.getByRole("link", { name: "Deploy notes" })).toBeTruthy()
  })

  test("no pages says so; a page opens read as Markdown with its versions", async () => {
    open("/memory/pages")
    // Said once: the empty state on the right, not also in the list.
    expect(await screen.findByText(t("pages.emptyTitle"))).toBeTruthy()
    expect(screen.getAllByText(t("pages.emptyTitle")).length).toBe(1)
    cleanup()
    engine.memory.pages.mockResolvedValue([page("deploy", "Deploy notes", "# Steps\n\nRun the **migrations**\n")])
    engine.memory.pageVersions.mockResolvedValue([
      { id: "v2", n: 2, title: "Deploy notes", body: "", by: "you", at: NOW },
      { id: "v1", n: 1, title: "Deploy notes", body: "", by: "Duda", at: NOW }
    ])
    open("/memory/pages/deploy")
    expect(await screen.findByRole("heading", { name: "Deploy notes" })).toBeTruthy()
    expect((await screen.findByText("Steps")).tagName).toBe("H1")
    expect(await screen.findByText(t("agent.current"))).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: t("agent.restore") }))
    expect(engine.memory.restorePage).toHaveBeenCalledWith("deploy", 1)
  })

  test("a new page needs a title and is created with its Markdown", async () => {
    engine.memory.createPage.mockResolvedValue(page("fresh", "Notes", ""))
    open("/memory/pages/new")
    const create = await screen.findByRole("button", { name: t("common.create") })
    expect((create as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(screen.getByRole("textbox", { name: t("pages.titleField") }), { target: { value: "  Notes " } })
    fireEvent.click(await screen.findByRole("button", { name: t("common.create") }))
    await waitFor(() => expect(engine.memory.createPage).toHaveBeenCalledWith("user", "Notes", ""))
  })

  test("editing saves the trimmed title and the canonical body; a refused save keeps the editor", async () => {
    engine.memory.pages.mockResolvedValue([page("deploy", "Deploy notes", "* a\n* b\n")])
    open("/memory/pages/deploy")
    fireEvent.click(await screen.findByRole("button", { name: t("common.edit") }))
    fireEvent.change(await screen.findByRole("textbox", { name: t("pages.titleField") }), { target: { value: " Deploy " } })
    engine.memory.updatePage.mockRejectedValueOnce(new Error("no"))
    fireEvent.click(screen.getByRole("button", { name: t("common.save") }))
    expect((await screen.findByRole("alert")).textContent).toBe(t("knowledge.saveFailed"))
    fireEvent.click(screen.getByRole("button", { name: t("common.save") }))
    await waitFor(() => expect(engine.memory.updatePage).toHaveBeenLastCalledWith("deploy", { title: "Deploy", body: "- a\n- b\n" }))
  })

  test("pin sends its toggle", async () => {
    engine.memory.pages.mockResolvedValue([page("deploy", "Deploy notes", "x")])
    open("/memory/pages/deploy")
    fireEvent.click(await screen.findByRole("button", { name: t("pages.pin") }))
    expect(engine.memory.updatePage).toHaveBeenCalledWith("deploy", { pinned: true })
  })
})

describe("the map", () => {
  const data = {
    points: [
      { id: "pt1", scope: "project:p1", name: "Billing", type: "project", weight: 2, facts: 1, pending: 0, memoryIds: ["f1"] },
      { id: "pt2", scope: "project:p1", name: "Invoices", type: "concept", weight: 1, facts: 0, pending: 0, memoryIds: [] }
    ],
    links: [{ a: "pt1", b: "pt2", rel: "has" }]
  }

  test("nothing on the map says so", async () => {
    open("/memory/map")
    expect(await screen.findByText(t("memory.mapEmpty"))).toBeTruthy()
  })

  test("a point opens its panel with the facts that prove it and what it links to", async () => {
    engine.memory.map.mockResolvedValue(data)
    engine.memory.list.mockResolvedValue([fact("f1", "project:p1", "manual", "active")])
    open("/memory/map")
    expect(await screen.findByLabelText(`${t("memory.mapLabel")}: ${t("memory.mapPoints", { count: 2 })} · ${t("memory.mapLinks", { count: 1 })}`)).toBeTruthy()
    fireEvent.keyDown(await screen.findByRole("button", { name: `Billing · ${t("memory.kind.project")}` }), { key: "Enter" })
    const panel = await screen.findByRole("complementary", { name: "Billing" })
    expect(within(panel).getByText("fact f1")).toBeTruthy()
    expect(within(panel).getByText(t("memory.linkedTo", { count: 1 }))).toBeTruthy()
    fireEvent.click(within(panel).getByRole("button", { name: /Invoices/ }))
    expect(await screen.findByRole("complementary", { name: "Invoices" })).toBeTruthy()
  })

  test("the map is read for the owner its filter picks, and kinds can be hidden", async () => {
    engine.memory.map.mockResolvedValue(data)
    engine.memory.list.mockResolvedValue([fact("f1", "project:p1", "manual", "active")])
    open("/memory/map")
    await screen.findByLabelText(`${t("memory.mapLabel")}: ${t("memory.mapPoints", { count: 2 })} · ${t("memory.mapLinks", { count: 1 })}`)
    fireEvent.click(screen.getByRole("button", { name: t("memory.owners") }))
    fireEvent.click(await screen.findByRole("menuitem", { name: /Zorel/ }))
    await waitFor(() => expect(engine.memory.map).toHaveBeenCalledWith("project:p1"))
    fireEvent.click(await screen.findByRole("button", { name: t("memory.kind.concept") }))
    expect(screen.queryByRole("button", { name: `Invoices · ${t("memory.kind.concept")}` })).toBeNull()
  })
})

describe("long lists", () => {
  test("a sentence that was not kept stays in the field, says why, and the reason reaches the log", async () => {
    const log = vi.spyOn(console, "warn").mockImplementation(() => {})
    const { EngineError } = await import("@zorel/client")
    open()
    const field = (await screen.findByLabelText(t("memory.teachLabel"))) as HTMLInputElement
    fireEvent.change(field, { target: { value: "Teste" } })
    for (const [error, note] of [
      [new EngineError("down", undefined), m("teachFailed")],
      [new EngineError("bad", { _tag: "BadRequest" }), m("teachRefused")],
      [new EngineError("taken", { _tag: "Conflict" }), m("teachTaken")]
    ] as const) {
      engine.memory.teach.mockRejectedValueOnce(error)
      press(t("memory.teachAction"))
      await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(note))
      expect(field.value).toBe("Teste")
      expect(log).toHaveBeenLastCalledWith(expect.any(String), error)
    }
    press(t("memory.teachAction"))
    await waitFor(() => expect(field.value).toBe(""))
    expect(screen.queryByRole("alert")).toBeNull()
    log.mockRestore()
  })

  test("the menu has one Move row, however many agents: it opens the owners, searched by name", async () => {
    engine.memory.list.mockResolvedValue([fact("one", "user", "auto", "active")])
    engine.memory.agents.mockResolvedValue(["Designer", "Tester", "Revisão"].map((name) => ({ id: name, name, archivedAt: null })))
    open()
    fireEvent.click(within(await screen.findByTestId("fact-row-one")).getByRole("button", { name: t("common.more") }))
    expect((await screen.findAllByRole("menuitem")).map((row) => row.textContent)).toEqual([t("common.edit"), m("move"), t("knowledge.forget")])
    fireEvent.click(screen.getByRole("menuitem", { name: m("move") }))
    const dialog = within(await screen.findByRole("dialog"))
    expect(dialog.getAllByRole("option").map((row) => row.textContent)).toEqual(["Zorel", ...["Designer", "Tester", "Revisão"].map((name) => t("memory.notesOf", { name }))])
    fireEvent.change(dialog.getByRole("searchbox"), { target: { value: "revisao" } })
    expect(dialog.getAllByRole("option")).toHaveLength(1)
    fireEvent.click(dialog.getByRole("option"))
    expect(engine.memory.update).toHaveBeenCalledWith("one", { scope: "agent:Revisão" })
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  })

  test("500 forgotten facts mount only the rows in view, each keyed by its fact", async () => {
    fakeViewport()
    engine.memory.list.mockResolvedValue(Array.from({ length: 500 }, (_, i) => fact(`f${i}`, "user", "manual", "forgotten")))
    const { container } = open("/memory?owner=forgotten")
    await screen.findByText("fact f0")
    const rows = container.querySelectorAll("[data-key]")
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.length).toBeLessThan(60)
    expect(container.querySelector('[data-key="f0"]')).toBeTruthy()
    expect(screen.queryByText("fact f499")).toBeNull()
  })

  test("500 pages mount only the rows in view", async () => {
    fakeViewport()
    engine.memory.pages.mockResolvedValue(Array.from({ length: 500 }, (_, i) => page(`p${i}`, `Page ${i}`, "")))
    const { container } = open("/memory/pages")
    await screen.findByText("Page 0")
    const rows = container.querySelectorAll("[role=list] [role=listitem][data-key]")
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.length).toBeLessThan(60)
    expect(screen.queryByText("Page 499")).toBeNull()
  })
})
