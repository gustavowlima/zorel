import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import type { ArtifactRef, ResolvedRef } from "@zorel/client"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

vi.mock("../../../engine", () => ({ engine: { changes: () => () => {}, refs: { resolve: vi.fn(async (refs: ArtifactRef[]) => refs.map((ref) => ({ ref, state: "ok", title: "Plano", kind: "document", updatedAt: Date.now() - 3_600_000 }))) } } }))
vi.mock("../../../platform", () => ({ platform: { call: vi.fn(async () => new TextEncoder().encode("<svg/>").buffer) } }))
import { EmbedCard, EmbedCardView, type EmbedCardViewProps } from "./embed-card"

const reference: ArtifactRef = { artifact: "a1", target: { kind: "page", id: "p2" }, mode: "card" }
const base: EmbedCardViewProps = { reference, state: "ok", editable: true, resolved: { ref: reference, state: "ok", title: "Plano", kind: "document", updatedAt: Date.now() - 2 * 3_600_000, preview: { url: "/api/artifacts/a1/preview", w: 4, h: 3 } } as ResolvedRef }

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => "blob:x")
  URL.revokeObjectURL = vi.fn()
})
afterEach(cleanup)

test("ok: a labelled group with title, kind meta, and the preview image", async () => {
  render(<EmbedCardView {...base} />)
  expect(screen.getByRole("group", { name: "Embedded Plano" })).toBeTruthy()
  expect(screen.getByText("Plano")).toBeTruthy()
  expect(screen.getByText("Updated 2 hours ago")).toBeTruthy()
  await waitFor(() => expect(screen.getByRole("group").querySelector("img")).toBeTruthy()) // it arrives after the download
})

test("ok: Open source goes to the route with the target; Copy link writes the shareable link; Unlink calls back", async () => {
  const onUnlink = vi.fn()
  const writeText = vi.fn(async () => undefined)
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true })
  render(<EmbedCardView {...base} onUnlink={onUnlink} />)
  fireEvent.click(screen.getByRole("button", { name: "Open source" }))
  expect(window.location.hash).toBe("#/artifacts/a1?page=p2")
  fireEvent.click(screen.getByRole("button", { name: "Copy link" }))
  expect(writeText).toHaveBeenCalledWith(`${location.origin}${location.pathname}#/artifacts/a1?page=p2`)
  fireEvent.click(screen.getByRole("button", { name: "Unlink" }))
  expect(onUnlink).toHaveBeenCalled()
})

test("Open source uses onOpen when given; Unlink is hidden when not editable", () => {
  const onOpen = vi.fn()
  render(<EmbedCardView {...base} editable={false} onUnlink={vi.fn()} onOpen={onOpen} />)
  fireEvent.click(screen.getByRole("button", { name: "Open source" }))
  expect(onOpen).toHaveBeenCalled()
  expect(screen.queryByRole("button", { name: "Unlink" })).toBeNull()
})

test("loading draws a centred spinner, no title, no actions", () => {
  render(<EmbedCardView {...base} state="loading" resolved={undefined} />)
  expect(screen.getByRole("status", { name: "Loading the embedded item" })).toBeTruthy()
  expect(screen.queryAllByRole("button")).toHaveLength(0)
})

test.each([
  ["denied", false, "You do not have access"],
  ["not_found", false, "The source was deleted or moved"],
  ["not_found", true, "The source is in the trash"],
  ["unsupported_origin", false, "Only this workspace for now"],
  ["unreachable", false, "Could not load the embedded item"]
] as const)("%s (trash %s) says %s, with no title", (state, inTrash, text) => {
  render(<EmbedCardView {...base} state={state} resolved={{ ref: reference, state, ...(inTrash && { inTrash }) }} />)
  expect(screen.getByText(text)).toBeTruthy()
  expect(screen.queryByText("Plano")).toBeNull()
  expect(screen.queryByRole("button", { name: "Open source" })).toBeNull()
})

test("unreachable offers Retry", () => {
  const onRetry = vi.fn()
  render(<EmbedCardView {...base} state="unreachable" resolved={undefined} onRetry={onRetry} />)
  fireEvent.click(screen.getByRole("button", { name: "Retry" }))
  expect(onRetry).toHaveBeenCalled()
})

test("EmbedCard resolves its own reference, and parts compose inside Root", async () => {
  render(<EmbedCard reference={reference} editable={false} />)
  expect(await screen.findByText("Plano")).toBeTruthy()
  cleanup()
  render(<EmbedCard reference={{ ...reference, artifact: "a2" }} editable={false}><EmbedCard.Title /></EmbedCard>)
  expect(await screen.findByText("Plano")).toBeTruthy()
  expect(screen.queryByRole("button")).toBeNull()
})

test("ok: Refresh calls back when given, and is absent for a card that cannot refresh or is not ok", () => {
  const onRefresh = vi.fn()
  const { rerender } = render(<EmbedCardView {...base} onRefresh={onRefresh} />)
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }))
  expect(onRefresh).toHaveBeenCalled()
  rerender(<EmbedCardView {...base} />)
  expect(screen.queryByRole("button", { name: "Refresh" })).toBeNull()
  rerender(<EmbedCardView {...base} state="denied" resolved={undefined} onRefresh={onRefresh} />)
  expect(screen.queryByRole("button", { name: "Refresh" })).toBeNull()
})
