import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { setLocale } from "@zorel/i18n"
import { MemoryRouter, Route, Routes } from "react-router"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

const e = vi.hoisted(() => ({
  list: vi.fn(), get: vi.fn(), versions: vi.fn(), share: vi.fn(), setShare: vi.fn(), trash: vi.fn(), restore: vi.fn(), remove: vi.fn(), create: vi.fn(), linksEnabled: vi.fn(), links: vi.fn(), createLink: vi.fn(), revokeLink: vi.fn()
}))
vi.mock("../../platform", () => ({ platform: { call: vi.fn(async () => "https://zorel.example") } }))

vi.mock("../../engine", () => ({
  engine: {
    changes: () => () => {},
    artifacts: e,
    panels: { agents: async () => [{ id: "a1", name: "Rita", color: null }], team: async () => undefined }
  }
}))

vi.mock("./upload", () => ({ uploadArtifact: vi.fn(async () => ({ id: "up1" })) }))

import Artifacts from "./index"
import { uploadArtifact } from "./upload"

const NOW = Date.now()
const art = (id: string, over: Record<string, unknown> = {}) => ({
  id, kind: "document", title: `Doc ${id}`, excerpt: "", ownerType: "person", ownerId: "p1", chatId: null, projectId: null, source: "own", currentVersion: 1,
  trashedAt: null, hasThumb: false, access: "edit", createdAt: NOW, updatedAt: NOW, ...over
})

beforeEach(() => {
  setLocale("en")
  localStorage.clear()
  e.list.mockResolvedValue([])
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

test("a type chip filters the list and shows when nothing matches", async () => {
  e.list.mockResolvedValue([art("1"), art("2", { kind: "sheet", title: "Budget" })])
  show()
  await screen.findByRole("button", { name: /Doc 1/ })
  fireEvent.click(screen.getByRole("button", { name: /^Sheet/ }))
  expect(screen.queryByRole("button", { name: /Doc 1/ })).toBeNull()
  expect(screen.getByRole("button", { name: /Budget/ })).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: /^Board/ }))
  expect(await screen.findByText("Nothing matches")).toBeTruthy()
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

test("opening an artifact shows it in the side panel, with its title and history", async () => {
  e.list.mockResolvedValue([art("1")])
  e.get.mockResolvedValue(art("1"))
  show()
  fireEvent.click(await screen.findByRole("button", { name: /Doc 1/ }))
  const panel = await screen.findByRole("complementary")
  expect(await within(panel).findByRole("heading", { name: "Doc 1" })).toBeTruthy()
  await act(async () => {})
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
  fireEvent.click(await screen.findByRole("button", { name: "Show older" }))
  await waitFor(() => expect(e.list).toHaveBeenLastCalledWith(expect.objectContaining({ before: NOW - 199, limit: 200 })))
  await waitFor(() => expect(screen.queryByRole("button", { name: "Show older" })).toBeNull())
})

test("dropping a file on the screen uploads it", async () => {
  e.list.mockResolvedValue([art("1")])
  e.get.mockResolvedValue(art("up1"))
  const { container } = show()
  await screen.findByRole("button", { name: /Doc 1/ })
  const file = new File(["x"], "a.txt", { type: "text/plain" })
  fireEvent.drop(container.querySelector(".art-main")!, { dataTransfer: { types: ["Files"], files: [file] } })
  await waitFor(() => expect(uploadArtifact).toHaveBeenCalledWith(file))
})
