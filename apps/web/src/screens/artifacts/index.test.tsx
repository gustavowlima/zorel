import { clearResourceCache } from "../../state/resource"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { setLocale } from "@zorel/i18n"
import { MemoryRouter, Route, Routes } from "react-router"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

const e = vi.hoisted(() => ({
  list: vi.fn(), get: vi.fn(), versions: vi.fn(), share: vi.fn(), setShare: vi.fn(), trash: vi.fn(), restore: vi.fn(), remove: vi.fn(), create: vi.fn(), linksEnabled: vi.fn(), links: vi.fn(), createLink: vi.fn(), revokeLink: vi.fn(), move: vi.fn()
}))
const f = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn(), rename: vi.fn(), move: vi.fn(), remove: vi.fn() }))
vi.mock("../../platform", () => ({ platform: { call: vi.fn(async () => "https://zorel.example") } }))

vi.mock("../../engine", () => ({
  engine: {
    changes: () => () => {},
    threadChanges: () => () => {},
    comments: { list: async () => [], setOrphaned: async () => ({}) },
    artifacts: e,
    folders: f,
    workspaces: { chats: async () => [{ id: "c1", title: "general" }], projects: async () => [{ id: "pr1", name: "Launch" }] },
    panels: { agents: async () => [{ id: "a1", name: "Rita", color: null }], team: async () => undefined }
  }
}))

vi.mock("./upload", () => ({ uploadArtifact: vi.fn(async () => ({ id: "up1" })) }))

import Artifacts from "./index"
import { forget } from "./list-memory"
import { uploadArtifact } from "./upload"

const NOW = Date.now()
const art = (id: string, over: Record<string, unknown> = {}) => ({
  id, kind: "document", title: `Doc ${id}`, excerpt: "", ownerType: "person", ownerId: "p1", chatId: null, projectId: null, source: "own", currentVersion: 1,
  trashedAt: null, hasThumb: false, access: "edit", createdAt: NOW, updatedAt: NOW, ...over
})

beforeEach(() => {
  clearResourceCache()
  forget()
  setLocale("en")
  localStorage.clear()
  e.list.mockResolvedValue([])
  f.list.mockResolvedValue([])
  e.share.mockResolvedValue({ workspace: "none", agents: "none", rows: [] })
  e.setShare.mockImplementation(async (_id: string, share: unknown) => share)
  e.versions.mockResolvedValue([])
  e.linksEnabled.mockResolvedValue(false) // links off: no link section
  e.links.mockResolvedValue([])
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const show = (path = "/artifacts") =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="artifacts/*" element={<Artifacts />} />
        <Route path="*" element={<p>elsewhere</p>} />
      </Routes>
    </MemoryRouter>
  )

test("while the list loads there is a status, then the empty state", async () => {
  show()
  expect(screen.getByRole("heading", { name: /artifacts/i })).toBeTruthy()
  expect(await screen.findByText("Nothing here yet")).toBeTruthy()
})

test("a list that cannot be read says so and tries again", async () => {
  e.list.mockRejectedValueOnce(new Error("offline"))
  show()
  const retry = await screen.findByRole("button", { name: "Try again" })
  e.list.mockResolvedValue([art("1")])
  fireEvent.click(retry)
  expect(await screen.findByRole("button", { name: /Doc 1/ })).toBeTruthy()
})

test("a type from the filter menu filters the list and shows when nothing matches", async () => {
  e.list.mockResolvedValue([art("1"), art("2", { kind: "sheet", title: "Budget" })])
  show()
  await screen.findByRole("button", { name: /Doc 1/ })
  const pick = (name: string) => {
    fireEvent.click(screen.getByRole("button", { name: /Filter/ }))
    fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name }))
  }
  pick("Sheet")
  expect(screen.queryByRole("button", { name: /Doc 1/ })).toBeNull()
  expect(screen.getByRole("button", { name: /Budget/ })).toBeTruthy()
  pick("Board")
  expect(await screen.findByText("Nothing matches")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Clear filters" }))
  expect(await screen.findByRole("button", { name: /Doc 1/ })).toBeTruthy()
})

test("the menu key on a card opens its menu, Escape closes it, Move to trash trashes", async () => {
  e.list.mockResolvedValue([art("1")])
  e.trash.mockResolvedValue(art("1"))
  show()
  const card = await screen.findByRole("button", { name: /Doc 1/ })
  fireEvent.keyDown(card, { key: "ContextMenu" })
  const menu = screen.getByRole("menu")
  fireEvent.keyDown(menu, { key: "Escape" })
  expect(screen.queryByRole("menu")).toBeNull()
  fireEvent.contextMenu(card)
  fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: "Move to trash" }))
  expect(e.trash).toHaveBeenCalledWith("1")
})

test("a viewer sees the destructive and sharing rows disabled", async () => {
  e.list.mockResolvedValue([art("1", { access: "view" })])
  show()
  fireEvent.contextMenu(await screen.findByRole("button", { name: /Doc 1/ }))
  const menu = within(screen.getByRole("menu"))
  expect((menu.getByRole("menuitem", { name: "Move to trash" }) as HTMLButtonElement).disabled).toBe(true)
  expect((menu.getByRole("menuitem", { name: "Share" }) as HTMLButtonElement).disabled).toBe(true)
})

test("the share dialog saves the changed levels and Cancel sends nothing", async () => {
  e.list.mockResolvedValue([art("1")])
  show()
  const open = async () => {
    fireEvent.contextMenu(await screen.findByRole("button", { name: /Doc 1/ }))
    fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: "Share" }))
    return screen.findByRole("dialog")
  }
  let dialog = await open()
  const save = within(dialog).getByRole("button", { name: "Save" }) as HTMLButtonElement
  await waitFor(() => expect(save.disabled).toBe(true)) // nothing changed yet
  fireEvent.click(within(dialog).getAllByRole("button", { name: /Everyone in the workspace/ })[0]!)
  fireEvent.click(await screen.findByRole("option", { name: "Can view" }))
  await waitFor(() => expect(save.disabled).toBe(false))
  fireEvent.click(save)
  await waitFor(() => expect(e.setShare).toHaveBeenCalledWith("1", { workspace: "view", agents: "none", rows: [] }))

  e.setShare.mockClear()
  dialog = await open()
  fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }))
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  expect(e.setShare).not.toHaveBeenCalled()
})

test("clicking a card opens the artifact's own route, not the side panel", async () => {
  e.list.mockResolvedValue([art("1")])
  e.get.mockResolvedValue(art("1"))
  show()
  fireEvent.click(await screen.findByRole("button", { name: /Doc 1/ }))
  expect(await screen.findByRole("heading", { name: "Doc 1" })).toBeTruthy()
  expect(screen.queryByRole("complementary")).toBeNull()
  await act(async () => {})
})

test("Open beside, in the card's menu, shows the side panel with its title", async () => {
  e.list.mockResolvedValue([art("1")])
  e.get.mockResolvedValue(art("1"))
  show()
  fireEvent.contextMenu(await screen.findByRole("button", { name: /Doc 1/ }))
  const menu = within(screen.getByRole("menu"))
  fireEvent.click(menu.getByRole("menuitem", { name: "Open beside" }))
  const panel = await screen.findByRole("complementary")
  expect(await within(panel).findByRole("heading", { name: "Doc 1" })).toBeTruthy()
  expect(within(panel).getByRole("button", { name: "Open full page" })).toBeTruthy()
  await act(async () => {})
})

test("a card shows its kind chip, who made it, where it lives, and date groups count their items", async () => {
  e.list.mockResolvedValue([art("1", { chatId: "c1" }), art("2", { kind: "sheet", projectId: "pr1", ownerType: "agent", ownerId: "a1" }), art("3")])
  show()
  const card = await screen.findByRole("button", { name: /Doc 1/ })
  expect(card.textContent).toContain("Document")
  expect(card.querySelector(".zr-art-foot")?.getAttribute("title")).toContain("general") // the place sits in the footer's tooltip
  const sheet = screen.getByRole("button", { name: /Doc 2/ })
  expect(sheet.textContent).toContain("Sheet")
  await waitFor(() => expect(sheet.querySelector(".zr-art-foot")?.getAttribute("title")).toContain("Launch"))
  expect(screen.getByRole("button", { name: /Doc 3/ }).querySelector(".zr-art-foot")?.getAttribute("title")).toContain("no channel")
  expect(screen.getByRole("heading", { name: /Today/ })).toBeTruthy()
})

test("coming back from an artifact finds the filters as they were and focus on its card", async () => {
  e.list.mockResolvedValue([art("1"), art("2", { kind: "sheet", title: "Budget" })])
  e.get.mockResolvedValue(art("2", { kind: "sheet", title: "Budget" }))
  const view = show()
  fireEvent.click(await screen.findByRole("button", { name: /Filter/ }))
  fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: "Sheet" }))
  fireEvent.click(await screen.findByRole("button", { name: /Budget/ }))
  await screen.findByRole("heading", { name: "Budget" })
  view.unmount()
  show() // the list again, as after a back navigation
  const card = await screen.findByRole("button", { name: /Budget/ })
  expect(screen.queryByRole("button", { name: /Doc 1/ })).toBeNull() // the Sheet filter held
  await waitFor(() => expect(document.activeElement).toBe(card))
})

test("the share dialog offers a public link only while the admin switch is on, and shows its address once", async () => {
  e.list.mockResolvedValue([art("1")])
  e.linksEnabled.mockResolvedValue(true)
  e.createLink.mockResolvedValue({ link: { id: "l1" }, token: "tok", path: "/api/public/artifacts/tok" })
  show()
  fireEvent.contextMenu(await screen.findByRole("button", { name: /Doc 1/ }))
  fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: "Share" }))
  const dialog = await screen.findByRole("dialog")
  fireEvent.click(await within(dialog).findByRole("button", { name: "Create link" }))
  await waitFor(() => expect(e.createLink).toHaveBeenCalledWith("1", {}))
  expect(await within(dialog).findByDisplayValue("https://zorel.example/api/public/artifacts/tok")).toBeTruthy()
})

test("without the admin switch the share dialog has no link section", async () => {
  e.list.mockResolvedValue([art("1")])
  e.linksEnabled.mockResolvedValue(false)
  show()
  fireEvent.contextMenu(await screen.findByRole("button", { name: /Doc 1/ }))
  fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: "Share" }))
  const dialog = await screen.findByRole("dialog")
  await waitFor(() => expect(e.linksEnabled).toHaveBeenCalled())
  expect(within(dialog).queryByRole("button", { name: "Create link" })).toBeNull()
})

test("a full page shows Show older, which asks for the next page before the oldest one", async () => {
  const page = Array.from({ length: 200 }, (_, i) => art(String(i), { updatedAt: NOW - i }))
  e.list.mockResolvedValueOnce(page).mockResolvedValueOnce([art("old", { updatedAt: NOW - 500 })])
  show()
  // Avoid computing accessible names for every action on 200 cards in jsdom.
  const older = (await screen.findByText("Show older")).closest("button")
  expect(older).toBeTruthy()
  fireEvent.click(older!)
  await waitFor(() => expect(e.list).toHaveBeenLastCalledWith(expect.objectContaining({ before: NOW - 199, limit: 200 })))
  await waitFor(() => expect(screen.queryByText("Show older")).toBeNull())
}, 20_000) // 200 cards, each with a drawn paper: slow in jsdom under a parallel run

test("dropping a file on the screen uploads it", async () => {
  e.list.mockResolvedValue([art("1")])
  e.get.mockResolvedValue(art("up1"))
  const { container } = show()
  await screen.findByRole("button", { name: /Doc 1/ })
  const file = new File(["x"], "a.txt", { type: "text/plain" })
  fireEvent.drop(container.querySelector("[data-part=drop-area]")!, { dataTransfer: { types: ["Files"], files: [file] } })
  await waitFor(() => expect(uploadArtifact).toHaveBeenCalledWith(file, {}))
})

const folder = (id: string, name: string, parentId: string | null = null, over: Record<string, unknown> = {}) => ({ id, name, parentId, createdBy: "p1", canManage: true, access: "edit", createdAt: NOW, updatedAt: NOW, ...over })

test("folders come before the files, the root lists only the root, and a folder opens in the address with a breadcrumb", async () => {
  f.list.mockResolvedValue([folder("f1", "Contracts"), folder("f2", "2026", "f1")])
  e.list.mockImplementation(async (q: { folder?: string }) => (q.folder === "f1" ? [art("9", { folderId: "f1" })] : [art("1"), art("2")]))
  show()
  const card = await screen.findByRole("button", { name: /Contracts/ })
  expect(e.list).toHaveBeenCalledWith(expect.objectContaining({ folder: "root" }))
  expect(screen.queryByRole("button", { name: /2026/ })).toBeNull() // a subfolder shows inside its parent only
  expect(card.compareDocumentPosition(screen.getByRole("button", { name: /Doc 2/ })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  fireEvent.click(card)
  expect(await screen.findByRole("button", { name: /Doc 9/ })).toBeTruthy()
  expect(e.list).toHaveBeenLastCalledWith(expect.objectContaining({ folder: "f1" }))
  expect(screen.getByRole("heading", { name: "Contracts" })).toBeTruthy()
  expect(screen.getByRole("button", { name: /^2026/ })).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Artifacts" })) // the crumb goes back to the top
  expect(await screen.findByRole("button", { name: /Doc 1/ })).toBeTruthy()
})

test("New > Folder asks for a name and creates it in the current folder; a refusal shows in the dialog", async () => {
  f.list.mockResolvedValue([folder("f1", "Contracts")])
  show("/artifacts?folder=f1")
  await screen.findByRole("heading", { name: "Contracts" })
  fireEvent.click(screen.getByRole("button", { name: /^New/ }))
  fireEvent.click(await screen.findByRole("menuitem", { name: "Folder" }))
  const dialog = await screen.findByRole("dialog")
  f.create.mockRejectedValueOnce(new Error('{"_tag":"folder.name_taken"}'))
  fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: " Drafts " } })
  fireEvent.click(within(dialog).getByRole("button", { name: "Create" }))
  expect(await within(dialog).findByText("A folder with this name is already here.")).toBeTruthy()
  f.create.mockResolvedValueOnce(folder("f3", "Drafts", "f1"))
  fireEvent.click(within(dialog).getByRole("button", { name: "Create" }))
  await waitFor(() => expect(f.create).toHaveBeenCalledTimes(2))
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  expect(f.create).toHaveBeenLastCalledWith("Drafts", "f1", undefined)
})

test("a new document is made inside the current folder", async () => {
  f.list.mockResolvedValue([folder("f1", "Contracts")])
  e.create.mockResolvedValue(art("n1"))
  show("/artifacts?folder=f1")
  await screen.findByRole("heading", { name: "Contracts" })
  fireEvent.click(screen.getByRole("button", { name: /^New/ }))
  fireEvent.click(await screen.findByRole("menuitem", { name: "Document" }))
  await waitFor(() => expect(e.create).toHaveBeenCalledWith(expect.objectContaining({ kind: "document", folderId: "f1" })))
})

test("the folder menu has Open, Rename, Move to and Delete; delete asks first and says nothing is lost", async () => {
  f.list.mockResolvedValue([folder("f1", "Contracts"), folder("f9", "Theirs", null, { canManage: false })])
  show()
  fireEvent.contextMenu(await screen.findByRole("button", { name: /Contracts/ }))
  const menu = within(screen.getByRole("menu"))
  expect(menu.getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["Open", "Rename", "Move to…", "Share", "Delete folder"])
  f.remove.mockResolvedValue(undefined)
  fireEvent.click(menu.getByRole("menuitem", { name: "Delete folder" }))
  const confirm = await screen.findByRole("dialog")
  expect(within(confirm).getByText("What is inside moves to the top level. Nothing is deleted.")).toBeTruthy()
  fireEvent.click(within(confirm).getByRole("button", { name: "Delete folder" }))
  await waitFor(() => expect(f.remove).toHaveBeenCalledWith("f1"))
  fireEvent.contextMenu(screen.getByRole("button", { name: /Theirs/ }))
  expect((within(screen.getByRole("menu")).getByRole("menuitem", { name: "Delete folder" }) as HTMLButtonElement).disabled).toBe(true)
})

test("Move to opens the tree, disables where it is now, and moves the artifact", async () => {
  f.list.mockResolvedValue([folder("f1", "Contracts"), folder("f2", "2026", "f1")])
  e.list.mockResolvedValue([art("1", { folderId: "f1" })])
  e.move.mockResolvedValue(art("1"))
  show("/artifacts?folder=f1")
  fireEvent.contextMenu(await screen.findByRole("button", { name: /Doc 1/ }))
  fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: "Move to…" }))
  const dialog = await screen.findByRole("dialog")
  expect((within(dialog).getByRole("radio", { name: "Contracts" }) as HTMLInputElement).disabled).toBe(true) // where it is
  expect((within(dialog).getByRole("button", { name: "Move here" }) as HTMLButtonElement).disabled).toBe(true)
  fireEvent.click(within(dialog).getByRole("radio", { name: "2026" }))
  fireEvent.click(within(dialog).getByRole("button", { name: "Move here" }))
  await waitFor(() => expect(e.move).toHaveBeenCalledWith("1", "f2", false))
})

test("dragging an artifact onto a folder moves it; a file drag is ignored by the folder", async () => {
  f.list.mockResolvedValue([folder("f1", "Contracts")])
  e.list.mockResolvedValue([art("1")])
  e.move.mockResolvedValue(art("1"))
  show()
  const card = await screen.findByRole("button", { name: /Doc 1/ })
  const target = screen.getByRole("button", { name: /Contracts/ })
  const data: Record<string, string> = {}
  const dataTransfer = { types: ["application/x-zorel-artifact"], setData: (k: string, v: string) => (data[k] = v), getData: (k: string) => data[k] ?? "", effectAllowed: "", dropEffect: "" }
  fireEvent.dragStart(card, { dataTransfer })
  fireEvent.dragOver(target, { dataTransfer })
  expect(target.getAttribute("data-dropping")).not.toBeNull()
  fireEvent.drop(target, { dataTransfer })
  await waitFor(() => expect(e.move).toHaveBeenCalledWith("1", "f1", false))
  e.move.mockClear()
  fireEvent.drop(target, { dataTransfer: { types: ["Files"], getData: () => "", files: [] } })
  expect(e.move).not.toHaveBeenCalled()
})

test("an empty folder says so; a folder that is not there offers the way back; search spans every folder", async () => {
  f.list.mockResolvedValue([folder("f1", "Contracts")])
  show("/artifacts?folder=f1")
  expect(await screen.findByText("This folder is empty")).toBeTruthy()
  cleanup()
  show("/artifacts?folder=gone")
  expect(await screen.findByText("Folder not found")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Go to Artifacts" }))
  await screen.findByRole("button", { name: /Contracts/ })
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "plan" } })
  await waitFor(() => expect(e.list).toHaveBeenLastCalledWith(expect.not.objectContaining({ folder: expect.anything() })))
})

test("the new-folder dialog is private by default and 'Specific people…' opens the share rows", async () => {
  show()
  await screen.findByText("Nothing here yet")
  fireEvent.click(screen.getByRole("button", { name: /^New/ }))
  fireEvent.click(await screen.findByRole("menuitem", { name: "Folder" }))
  const dialog = await screen.findByRole("dialog")
  expect(within(dialog).getByRole("button", { name: /Who can open it/ }).textContent).toContain("Only me")
  expect(within(dialog).queryByText("General access")).toBeNull()
  fireEvent.click(within(dialog).getByRole("button", { name: /Who can open it/ }))
  fireEvent.click(await screen.findByRole("option", { name: "Specific people…" }))
  fireEvent.click(await within(dialog).findByRole("button", { name: /Everyone in the workspace/ }))
  fireEvent.click(await screen.findByRole("option", { name: "Can view" }))
  f.create.mockResolvedValue(folder("f5", "Shared", null))
  fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "Shared" } })
  fireEvent.click(within(dialog).getByRole("button", { name: "Create" }))
  await waitFor(() => expect(f.create).toHaveBeenCalledWith("Shared", null, { workspace: "view", agents: "none", rows: [] }))
})

test("a move that would give more people access lists them and only goes through confirmed", async () => {
  f.list.mockResolvedValue([folder("f1", "Team")])
  e.list.mockResolvedValue([art("1")])
  const { EngineError } = await import("@zorel/client")
  e.move.mockRejectedValueOnce(new EngineError("x", { _tag: "folder.widens", gains: [{ subject: "workspace", level: "view" }] }))
  show()
  const card = await screen.findByRole("button", { name: /Doc 1/ })
  const target = screen.getByRole("button", { name: /Team/ })
  const data: Record<string, string> = {}
  const dataTransfer = { types: ["application/x-zorel-artifact"], setData: (k: string, v: string) => (data[k] = v), getData: (k: string) => data[k] ?? "", effectAllowed: "", dropEffect: "" }
  fireEvent.dragStart(card, { dataTransfer })
  fireEvent.drop(target, { dataTransfer })
  const dialog = await screen.findByRole("dialog")
  expect(within(dialog).getByText("Give more people access?")).toBeTruthy()
  expect(within(dialog).getByText("Everyone in the workspace")).toBeTruthy()
  expect(within(dialog).getByText("can view")).toBeTruthy()
  e.move.mockResolvedValueOnce(art("1"))
  fireEvent.click(within(dialog).getByRole("button", { name: "Move and share" }))
  await waitFor(() => expect(e.move).toHaveBeenLastCalledWith("1", "f1", true))
})

test("a folder seen only through something inside it is marked restricted, still named, and cannot be shared or filed into", async () => {
  f.list.mockResolvedValue([folder("f1", "Theirs", null, { access: "none", canManage: false })])
  e.list.mockResolvedValue([art("9", { folderId: "f1" })])
  show("/artifacts?folder=f1")
  expect(await screen.findByRole("heading", { name: /Theirs/ })).toBeTruthy()
  expect(screen.getByRole("img", { name: /only because of something inside/ })).toBeTruthy()
  expect(await screen.findByRole("button", { name: /Doc 9/ })).toBeTruthy()
  expect(screen.queryByRole("button", { name: "Share" })).toBeNull() // no share button for someone who cannot manage it
})

test("Share in the folder menu opens the folder's own sharing", async () => {
  f.list.mockResolvedValue([folder("f1", "Team")])
  const shareFolder = vi.fn(async () => ({ workspace: "none", agents: "none", rows: [], inherited: [{ subject: "workspace", level: "view", folderId: "f0", from: "Top" }] }))
  ;(f as Record<string, unknown>).share = shareFolder
  show()
  fireEvent.contextMenu(await screen.findByRole("button", { name: /Team/ }))
  fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: "Share" }))
  const dialog = await screen.findByRole("dialog")
  expect(await within(dialog).findByText("inherited from Top")).toBeTruthy()
  expect(shareFolder).toHaveBeenCalledWith("f1")
})

test("an empty library keeps the header and offers Upload inside the empty state", async () => {
  show()
  await screen.findByText("Nothing here yet")
  expect(screen.getByRole("button", { name: /Filter/ })).toBeTruthy()
  expect(screen.getByRole("button", { name: /^New/ })).toBeTruthy()
  expect(screen.getByRole("button", { name: "Upload a file" })).toBeTruthy()
  for (const name of ["Create document", "Create spreadsheet", "Create board"]) expect(screen.getByRole("button", { name })).toBeTruthy()
})

test("active filters show as chips only while one is on, and each x clears just its own", async () => {
  e.list.mockResolvedValue([art("1"), art("2", { kind: "sheet", title: "Budget" })])
  show()
  await screen.findByRole("button", { name: /Doc 1/ })
  expect(screen.queryByRole("list", { name: "Active filters" })).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: /Filter/ }))
  fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: "Sheet" }))
  fireEvent.click(screen.getByRole("button", { name: /Filter/ }))
  fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: "Made by people" }))
  const chips = await screen.findByRole("list", { name: "Active filters" })
  expect(within(chips).getAllByRole("listitem")).toHaveLength(1) // the kind is already marked in its own row
  expect(screen.getByRole("button", { name: "Spreadsheets" }).getAttribute("aria-pressed")).toBe("true")
  fireEvent.click(screen.getByRole("button", { name: "All" }))
  expect(await screen.findByRole("button", { name: /Doc 1/ })).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Remove filter Made by people" }))
  expect(screen.queryByRole("list", { name: "Active filters" })).toBeNull()
})

test("a file in upload shows an in-progress card, and the drop hint is announced", async () => {
  let finish: (v: { id: string }) => void = () => {}
  vi.mocked(uploadArtifact).mockImplementationOnce(() => new Promise((r) => { finish = r as typeof finish }))
  const { container } = show()
  await screen.findByText("Nothing here yet")
  const area = container.querySelector("[data-part=drop-area]")!
  fireEvent.dragOver(area, { dataTransfer: { types: ["Files"] } })
  expect(screen.getByRole("status").textContent).toBe("Drop files to upload")
  const file = new File(["x"], "report.pdf", { type: "application/pdf" })
  fireEvent.drop(area, { dataTransfer: { types: ["Files"], files: [file] } })
  const list = await screen.findByRole("list", { name: "Uploads in progress" })
  expect(within(list).getByText("report.pdf")).toBeTruthy()
  expect(within(list).getByText("Uploading…")).toBeTruthy()
  await act(async () => finish({ id: "up1" }))
  await waitFor(() => expect(screen.queryByRole("list", { name: "Uploads in progress" })).toBeNull())
})

test("the last change leads the library, once, and a filter takes the lead away", async () => {
  e.list.mockResolvedValue([art("1", { updatedAt: NOW - 5000 }), art("2", { kind: "sheet", title: "Budget" })])
  show()
  const lead = await screen.findByRole("button", { name: /Budget/ })
  expect(lead.textContent).toContain("Continue")
  expect(screen.getAllByRole("button", { name: /Budget/ })).toHaveLength(1)
  fireEvent.click(screen.getByRole("button", { name: "Documents" }))
  expect(screen.queryByText("Continue")).toBeNull()
})
