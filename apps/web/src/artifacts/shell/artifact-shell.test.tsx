import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { setLocale } from "@zorel/i18n"
import { MemoryRouter, Route, Routes, useParams } from "react-router"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { sameShare, shareError, withRow } from "./share-draft"

const e = vi.hoisted(() => ({ get: vi.fn(), versions: vi.fn(), share: vi.fn(), linksEnabled: vi.fn(), links: vi.fn(), restoreVersion: vi.fn(), rename: vi.fn(), nameVersion: vi.fn(), copyVersion: vi.fn(), revokeLink: vi.fn(), createLink: vi.fn(), setPublicLinks: vi.fn() }))
const me = vi.hoisted(() => ({ role: "owner" as string | undefined }))
vi.mock("./team", () => ({ teamOnce: async () => (me.role ? { me: { id: "p1", role: me.role }, name: null, members: [], invitations: [] } : undefined) }))
vi.mock("../../engine", () => ({
  engine: { folders: { list: async () => [] }, changes: () => () => {}, threadChanges: () => () => {}, comments: { list: async () => [], setOrphaned: async () => ({}) }, artifacts: e, panels: { agents: async () => [{ id: "a1", name: "Rita", color: null }], team: async () => undefined } }
}))
vi.mock("../../platform", () => ({ platform: { call: async (command: string) => (command === "engine_base" ? "https://zorel.example" : new ArrayBuffer(0)) } }))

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
  e.rename.mockResolvedValue(meta)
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

test("on a phone, find is a row of the … menu", async () => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(max-width: 760px)", addEventListener() {}, removeEventListener() {} }))
  e.get.mockResolvedValue({ ...meta, kind: "document" })
  show()
  await screen.findByRole("heading", { name: "Plan" })
  expect(screen.queryByRole("button", { name: /^Find/ })).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "More actions" }))
  expect(await screen.findByRole("menuitem", { name: /^Find/ })).toBeTruthy()
  vi.unstubAllGlobals()
})

test("picking an old version shows the banner and Restore sends that version", async () => {
  show()
  await screen.findByRole("heading", { name: "Plan" })
  fireEvent.click(screen.getByRole("button", { name: "More actions" }))
  fireEvent.click(await screen.findByRole("menuitem", { name: "Version history" }))
  const drawer = await screen.findByRole("complementary", { name: "Version history" })
  fireEvent.click(await within(drawer).findByText("Edited by the agent"))
  expect(await screen.findByText(/You are viewing the version from/)).toBeTruthy()
  fireEvent.click(within(drawer).getByRole("button", { name: "Restore" }))
  // It asks first: nothing is sent until the dialog is confirmed, and Cancel sends nothing.
  const ask = await screen.findByRole("dialog", { name: "Restore this version?" })
  expect(within(ask).getByText(/current content is kept as a version/)).toBeTruthy()
  fireEvent.click(within(ask).getByRole("button", { name: "Cancel" }))
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  expect(e.restoreVersion).not.toHaveBeenCalled()
  fireEvent.click(within(drawer).getByRole("button", { name: "Restore" }))
  fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Restore" }))
  await waitFor(() => expect(e.restoreVersion).toHaveBeenCalledWith("d1", 2))
  await waitFor(() => expect(screen.queryByText(/You are viewing the version from/)).toBeNull())
})

test("the current version offers its name and a copy; Restore comes with an old one", async () => {
  show()
  await screen.findByRole("heading", { name: "Plan" })
  fireEvent.click(screen.getByRole("button", { name: "More actions" }))
  fireEvent.click(await screen.findByRole("menuitem", { name: "Version history" }))
  const drawer = await screen.findByRole("complementary", { name: "Version history" })
  expect(await within(drawer).findByRole("button", { name: "Duplicate" })).toBeTruthy()
  expect(within(drawer).queryByRole("button", { name: "Restore" })).toBeNull()
  fireEvent.click(await within(drawer).findByText("Edited by the agent"))
  expect(await within(drawer).findByRole("button", { name: "Restore" })).toBeTruthy()
})

test("one switch makes the public link and copies it; turning it off asks first and revokes every one", async () => {
  me.role = "member"
  e.linksEnabled.mockResolvedValue(true)
  e.links.mockResolvedValue([])
  e.createLink.mockResolvedValue({ token: "abc" })
  e.revokeLink.mockResolvedValue(undefined)
  const writeText = vi.fn().mockResolvedValue(undefined)
  Object.assign(navigator, { clipboard: { writeText } })
  render(<ShareLinks artifact={meta as never} />)
  const on = await screen.findByRole("switch", { name: "Anyone with the link" })
  e.links.mockResolvedValue([{ id: "l1", version: null, expiresAt: null, revokedAt: null, hasPassword: false, uses: 2 }])
  fireEvent.click(on)
  await waitFor(() => expect(writeText).toHaveBeenCalledWith("https://zorel.example/shared#abc"))
  expect(e.createLink).toHaveBeenCalledWith("d1", {})
  expect(await screen.findByText(/Latest version · 2 opens/)).toBeTruthy()
  expect(screen.getByText(/Copy it now/)).toBeTruthy()
  fireEvent.click(screen.getByRole("switch", { name: "Anyone with the link" }))
  const ask = await screen.findByRole("dialog", { name: "Stop sharing publicly?" })
  expect(e.revokeLink).not.toHaveBeenCalled()
  fireEvent.click(within(ask).getByRole("button", { name: "Stop sharing" }))
  await waitFor(() => expect(e.revokeLink).toHaveBeenCalledWith("l1"))
})

test("the name renames in place: Enter saves the trimmed name, Escape cancels, an empty name is refused", async () => {
  show()
  fireEvent.click(await screen.findByRole("button", { name: "Plan" }))
  let box = (await screen.findByRole("textbox", { name: "Name" })) as HTMLInputElement
  // The input sits in the same box as the static name, so nothing moves while editing.
  expect(box.closest("h1, h2")).toBeTruthy()
  expect(box.value).toBe("Plan") // the old name only, never the new one appended to it
  expect(screen.queryByRole("heading", { name: /Plan.*Plan/ })).toBeNull()
  fireEvent.change(box, { target: { value: "   " } })
  fireEvent.keyDown(box, { key: "Enter" })
  expect(await screen.findByText("A name is needed")).toBeTruthy()
  expect(e.rename).not.toHaveBeenCalled()
  fireEvent.keyDown(box, { key: "Escape" })
  expect(screen.queryByRole("textbox", { name: "Name" })).toBeNull()
  expect(e.rename).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole("button", { name: "Plan" }))
  box = (await screen.findByRole("textbox", { name: "Name" })) as HTMLInputElement
  fireEvent.change(box, { target: { value: "  Roadmap  " } })
  fireEvent.keyDown(box, { key: "Enter" })
  await waitFor(() => expect(e.rename).toHaveBeenCalledWith("d1", "Roadmap"))
})

test("share rows: a level of none drops the row, a typed engine error becomes a sentence", () => {
  const rows = withRow([], { subject: "agent", id: "a1" }, "edit")
  expect(rows).toEqual([{ subject: "agent", id: "a1", level: "edit" }])
  expect(withRow(rows, { subject: "agent", id: "a1" }, "none")).toEqual([])
  expect(sameShare({ workspace: "view", agents: "none", rows }, { workspace: "view", agents: "none", rows: [...rows] })).toBe(true)
  expect(shareError(new Error("artifact.sharing_forbidden"))).toMatch(/owner/)
  expect(shareError(new Error("boom"))).toBe("Couldn't save the access")
})

test("public links that are off say so: an admin allows them there, a member is told who can; a local engine shows nothing", async () => {
  e.links.mockResolvedValue([])
  e.linksEnabled.mockResolvedValue(false)
  e.setPublicLinks.mockResolvedValue({})
  me.role = "member"
  const member = render(<ShareLinks artifact={meta as never} />)
  expect(await screen.findByText(/An admin can allow them/)).toBeTruthy()
  expect(screen.queryByRole("button", { name: "Allow" })).toBeNull()
  member.unmount()
  me.role = "owner"
  const owner = render(<ShareLinks artifact={meta as never} />)
  fireEvent.click(await screen.findByRole("button", { name: "Allow" }))
  await waitFor(() => expect(e.setPublicLinks).toHaveBeenCalledWith(true))
  owner.unmount()
  me.role = undefined
  const local = render(<ShareLinks artifact={meta as never} />)
  await waitFor(() => expect(e.links).toHaveBeenCalledTimes(4))
  expect(local.container.querySelector("section")).toBeNull()
})

const chatItem = async () => {
  fireEvent.click(screen.getByRole("button", { name: "More actions" }))
  const found = screen.queryByRole("menuitem", { name: "Chat" })
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" })
  return found
}

test("Chat, Pages and Expand live in the More menu, only where the artifact has no editor of its own; Comments and Share stay in the header", async () => {
  show()
  await screen.findByRole("heading", { name: "Plan" })
  expect(screen.queryByRole("button", { name: "Chat" })).toBeNull() // never a header button now
  expect(screen.getByRole("button", { name: "Share" })).toBeTruthy()
  expect(await chatItem()).toBeTruthy() // a pdf: a viewer, no dock
  cleanup()
  for (const kind of ["document", "sheet", "board"]) {
    e.get.mockResolvedValue({ ...meta, kind })
    show()
    await screen.findByRole("heading", { name: "Plan" })
    expect(await chatItem()).toBeNull()
    cleanup()
  }
  e.get.mockResolvedValue({ ...meta, kind: "document", access: "view" }) // someone who may only read has no dock either
  show()
  await screen.findByRole("heading", { name: "Plan" })
  expect(await chatItem()).toBeTruthy()
})

const CopyPage = () => {
  const { id = "d1" } = useParams()
  return <ArtifactShell key={id} id={id} mode="page" />
}

test("Make a copy opens the copy, says so, and goes back to the original on request", async () => {
  e.copyVersion.mockResolvedValue({ ...meta, id: "d2", title: "Copy of Plan" })
  render(<MemoryRouter initialEntries={["/artifacts/d1"]}><Routes><Route path="/artifacts/:id" element={<CopyPage />} /></Routes></MemoryRouter>)
  fireEvent.click(await screen.findByRole("button", { name: "More actions" }))
  fireEvent.click(await screen.findByRole("menuitem", { name: "Make a copy" }))
  expect(await screen.findByText("You are looking at the copy.")).toBeTruthy()
  expect(e.copyVersion).toHaveBeenCalledWith("d1", 3, "Copy of Plan")
  await waitFor(() => expect(e.get).toHaveBeenLastCalledWith("d2"))
  fireEvent.click(await screen.findByRole("button", { name: "Open the original" }))
  await waitFor(() => expect(screen.queryByText("You are looking at the copy.")).toBeNull())
  expect(e.get).toHaveBeenLastCalledWith("d1")
})
