// The shell's side of comments: the header button with the number of open threads, and the `comment` level in the share dialog.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { setLocale } from "@zorel/i18n"
import { MemoryRouter } from "react-router"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

const e = vi.hoisted(() => ({ share: vi.fn(), setShare: vi.fn(), linksEnabled: vi.fn(), links: vi.fn(), versions: vi.fn() }))
vi.mock("../../engine", () => ({
  engine: { folders: { list: async () => [] }, changes: () => () => {}, artifacts: e, panels: { agents: async () => [{ id: "a1", name: "Rita", color: null }], team: async () => undefined } }
}))
vi.mock("../../platform", () => ({ platform: { call: async () => new ArrayBuffer(0) } }))

import { ShareDialog } from "./share-dialog"
import { LEVELS, levelOptions, withRow } from "./share-draft"
import { ShellHeader } from "./shell-header"

const NOW = Date.now()
const meta = { id: "d1", kind: "document", title: "Plan", excerpt: "", ownerType: "person", ownerId: "p1", chatId: null, projectId: null, source: "own", currentVersion: 1, trashedAt: null, hasThumb: false, access: "edit", createdAt: NOW, updatedAt: NOW } as never

beforeEach(() => {
  setLocale("en")
  e.share.mockResolvedValue({ workspace: "none", agents: "none", rows: [{ subject: "agent", id: "a1", level: "view" }] })
  e.linksEnabled.mockResolvedValue(false)
  e.links.mockResolvedValue([])
  e.versions.mockResolvedValue([])
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const header = (comments?: { open: boolean; count: number; onToggle: () => void }) =>
  render(<MemoryRouter><ShellHeader artifact={meta} mode="panel" participants={[]} onList={() => {}} onShare={() => {}} onAvatars={() => {}} chatOpen={false} comments={comments} onMenu={() => {}} /></MemoryRouter>)

test("the Comments button carries the open count in its name, shows pressed and toggles the panel", () => {
  const toggle = vi.fn()
  header({ open: true, count: 3, onToggle: toggle })
  expect(screen.getByRole("button", { name: "Find in this artifact" })).toBeTruthy()
  const button = screen.getByRole("button", { name: "Comments, 3 open" })
  expect(button.getAttribute("aria-pressed")).toBe("true")
  fireEvent.click(button)
  expect(toggle).toHaveBeenCalled()
})

test("no count when nothing is open; a kind without comments has no button", () => {
  header({ open: false, count: 0, onToggle: () => {} })
  expect(screen.getByRole("button", { name: "Comments" }).getAttribute("aria-pressed")).toBe("false")
  cleanup()
  header(undefined)
  expect(screen.queryByRole("button", { name: /Comments/ })).toBeNull()
})

test("the level picker has comment between view and edit, and a comment row is kept", () => {
  expect(LEVELS).toEqual(["none", "view", "comment", "edit"])
  expect(levelOptions().map((o) => o.label)).toEqual(["No access", "Can view", "Can comment", "Can edit"])
  setLocale("pt-BR")
  expect(levelOptions().map((o) => o.label)).toContain("Pode comentar")
  expect(withRow([], { subject: "person", id: "p2" }, "comment")).toEqual([{ subject: "person", id: "p2", level: "comment" }])
})

test("the share dialog offers Can comment in a row's level list", async () => {
  render(<ShareDialog artifact={meta} onClose={() => {}} />)
  const dialog = await screen.findByRole("dialog")
  fireEvent.click(await within(dialog).findByRole("button", { name: /Access for Rita/ }))
  const list = await screen.findByRole("listbox")
  expect(within(list).getAllByRole("option").map((o) => o.textContent)).toEqual(["No access", "Can view", "Can comment", "Can edit"])
})
