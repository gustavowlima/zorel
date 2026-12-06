import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { setLocale } from "@zorel/i18n"
import { MemoryRouter } from "react-router"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { sameShare, shareError, withRow } from "./share-draft"

const e = vi.hoisted(() => ({ get: vi.fn(), versions: vi.fn(), share: vi.fn(), linksEnabled: vi.fn(), links: vi.fn(), restoreVersion: vi.fn(), nameVersion: vi.fn(), copyVersion: vi.fn() }))
vi.mock("../../engine", () => ({
  engine: { changes: () => () => {}, artifacts: e, panels: { agents: async () => [{ id: "a1", name: "Rita", color: null }], team: async () => undefined } }
}))
vi.mock("../../platform", () => ({ platform: { call: async () => new ArrayBuffer(0) } }))

import { ArtifactShell } from "./artifact-shell"
import { ShareLinks } from "./share-links"

const NOW = Date.now()
const meta = { id: "d1", kind: "pdf", title: "Plan", excerpt: "", ownerType: "person", ownerId: "p1", chatId: null, projectId: null, source: "own", currentVersion: 3, trashedAt: null, hasThumb: false, access: "edit", createdAt: NOW, updatedAt: NOW }
const version = (n: number, over: Record<string, unknown> = {}) => ({ n, name: null, contentType: "application/pdf", size: 1, sha256: "x", authorType: "person", authorId: "p1", runId: null, createdAt: NOW - (3 - n) * 1000, ...over })

beforeEach(() => {
  setLocale("en")
  e.get.mockResolvedValue(meta)
  e.share.mockResolvedValue({ workspace: "none", agents: "none", rows: [] })
  e.versions.mockResolvedValue([version(1), version(2, { authorType: "agent", authorId: "a1", runId: "r1" }), version(3)])
  e.restoreVersion.mockResolvedValue(meta)
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const show = () => render(<MemoryRouter><ArtifactShell id="d1" mode="page" /></MemoryRouter>)

test("the header says what is saved once, and the history lists versions with the agent's edit", async () => {
  show()
  await screen.findByRole("heading", { name: "Plan" })
  expect(screen.getAllByText(/^Saved/)).toHaveLength(1)
  fireEvent.click(screen.getByRole("button", { name: "More actions" }))
  fireEvent.click(await screen.findByRole("menuitem", { name: "Version history" }))
  const drawer = await screen.findByRole("complementary", { name: "Version history" })
  expect(await within(drawer).findByText("Edited by the agent")).toBeTruthy()
  expect(within(drawer).getByText("Current")).toBeTruthy()
})

test("picking an old version shows the banner and Restore sends that version", async () => {
  show()
  await screen.findByRole("heading", { name: "Plan" })
  fireEvent.click(screen.getByRole("button", { name: "More actions" }))
  fireEvent.click(await screen.findByRole("menuitem", { name: "Version history" }))
  const drawer = await screen.findByRole("complementary", { name: "Version history" })
  fireEvent.click(await within(drawer).findByText("Edited by the agent"))
  expect(await screen.findByText(/You are viewing the version from/)).toBeTruthy()
  fireEvent.click(within(drawer).getByRole("button", { name: "Restore this version" }))
  await waitFor(() => expect(e.restoreVersion).toHaveBeenCalledWith("d1", 2))
  await waitFor(() => expect(screen.queryByText(/You are viewing the version from/)).toBeNull())
})

test("share rows: a level of none drops the row, a typed engine error becomes a sentence", () => {
  const rows = withRow([], { subject: "agent", id: "a1" }, "edit")
  expect(rows).toEqual([{ subject: "agent", id: "a1", level: "edit" }])
  expect(withRow(rows, { subject: "agent", id: "a1" }, "none")).toEqual([])
  expect(sameShare({ workspace: "view", agents: "none", rows }, { workspace: "view", agents: "none", rows: [...rows] })).toBe(true)
  expect(shareError(new Error("artifact.sharing_forbidden"))).toMatch(/owner/)
  expect(shareError(new Error("boom"))).toBe("Couldn't save the access")
})

test("link creation shows for a member only while the engine allows public links", async () => {
  e.links.mockResolvedValue([])
  e.linksEnabled.mockResolvedValue(false)
  const off = render(<ShareLinks artifact={meta as never} />)
  await waitFor(() => expect(e.linksEnabled).toHaveBeenCalled())
  expect(off.container.querySelector("section")).toBeNull()
  off.unmount()
  e.linksEnabled.mockResolvedValue(true)
  render(<ShareLinks artifact={meta as never} />)
  expect(await screen.findByRole("region")).toBeTruthy()
})
