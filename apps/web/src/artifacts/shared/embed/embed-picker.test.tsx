import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

const list = vi.fn()
vi.mock("../../../engine", () => ({ engine: { changes: () => () => {}, artifacts: { list: (...a: unknown[]) => list(...a) } } }))
const bytesOf = vi.fn()
vi.mock("../../shell/bytes", () => ({ artifactBytes: (...a: unknown[]) => bytesOf(...a) }))
import { docTargets } from "./embed-targets"
import { EmbedPicker } from "./embed-picker"

const meta = (id: string, kind: string, title: string) => ({ id, kind, title, excerpt: "", ownerType: "person", ownerId: "ana", chatId: null, projectId: null, source: "own", currentVersion: 1, trashedAt: null, hasThumb: false, access: "edit", createdAt: 0, updatedAt: 0 })
const DOC = JSON.stringify({ format: "zorel-doc", version: 1, pages: [{ id: "p1", title: "Intro", markdown: "# Goals\n\ntext\n\n## Risks\n\nmore" }, { id: "p2", title: "", markdown: "plain" }] })
const buffer = (text: string) => new TextEncoder().encode(text).buffer

beforeEach(() => {
  list.mockResolvedValue([meta("d1", "document", "Plano"), meta("b1", "board", "Quadro"), meta("self", "document", "Eu")])
  bytesOf.mockResolvedValue(buffer(DOC))
})
afterEach(cleanup)

test("docTargets lists the whole artifact, pages and titled sections", () => {
  const options = docTargets(new TextEncoder().encode(DOC))
  expect(options.map((o) => o.id)).toEqual(["whole", "page:p1", "section:p1/s1", "section:p1/s2", "page:p2"])
  expect(options[2]?.target).toEqual({ kind: "section", id: "p1/s1" })
  expect(options[4]?.label).toBe("Page: Page 2")
  expect(docTargets(new TextEncoder().encode(`{"format":"zorel-doc","version":9,"pages":[]}`)).map((o) => o.id)).toEqual(["whole"])
})

test("picking a board embeds it whole as a card; the artifact being edited is not offered", async () => {
  const onPick = vi.fn()
  render(<EmbedPicker isOpen onClose={vi.fn()} onPick={onPick} exclude="self" />)
  await screen.findByRole("option", { name: "Quadro" })
  expect(screen.queryByRole("option", { name: "Eu" })).toBeNull()
  expect(screen.getByRole("button", { name: "Embed" }).hasAttribute("disabled")).toBe(true)
  fireEvent.click(screen.getByRole("option", { name: "Quadro" }))
  fireEvent.click(screen.getByRole("button", { name: "Embed" }))
  expect(onPick).toHaveBeenCalledWith({ artifact: "b1", mode: "live" }) // follows its source by default
})

test("a document offers its parts; Keep updated is on by default; turning it off freezes the reference as a card", async () => {
  const onPick = vi.fn()
  render(<EmbedPicker isOpen onClose={vi.fn()} onPick={onPick} />)
  fireEvent.click(await screen.findByRole("option", { name: "Plano" }))
  const part = await screen.findByRole("button", { name: /What to embed/ })
  fireEvent.click(part)
  fireEvent.click(await screen.findByRole("option", { name: /Section: Risks/ }))
  expect(screen.getByRole("switch", { name: "Keep updated" }).hasAttribute("data-selected") || (screen.getByRole("switch", { name: "Keep updated" }) as HTMLInputElement).checked).toBe(true)
  fireEvent.click(screen.getByRole("switch", { name: "Keep updated" }))
  fireEvent.click(screen.getByRole("button", { name: "Embed" }))
  await waitFor(() => expect(onPick).toHaveBeenCalledWith({ artifact: "d1", target: { kind: "section", id: "p1/s2" }, mode: "card" }))
})

test("a pasted link is validated and returned; a bad one shows an error and keeps Embed off", async () => {
  const onPick = vi.fn()
  const onClose = vi.fn()
  render(<EmbedPicker isOpen onClose={onClose} onPick={onPick} />)
  const field = screen.getByRole("searchbox")
  fireEvent.change(field, { target: { value: "https://example.com/nope" } })
  expect(await screen.findByText("That is not a link to an artifact")).toBeTruthy()
  expect(screen.getByRole("button", { name: "Embed" }).hasAttribute("disabled")).toBe(true)
  fireEvent.change(field, { target: { value: "zorel://artifact/a9#page=p2" } })
  fireEvent.click(screen.getByRole("button", { name: "Embed" }))
  expect(onPick).toHaveBeenCalledWith({ artifact: "a9", target: { kind: "page", id: "p2" }, mode: "live" })
  expect(onClose).toHaveBeenCalled()
})
