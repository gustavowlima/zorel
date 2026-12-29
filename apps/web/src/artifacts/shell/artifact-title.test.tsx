// An artifact owned by a document (an inline table) shows a crumb back to that document between the list and its own name.
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { MemoryRouter, useLocation } from "react-router"
import { afterEach, expect, test, vi } from "vitest"

vi.mock("../../engine", () => ({ engine: { folders: { list: async () => [] }, changes: () => () => {}, artifacts: { get: vi.fn(async () => ({ id: "doc1", title: "Plano" })), rename: vi.fn() } } }))
import { ArtifactTitle } from "./artifact-title"

afterEach(cleanup)
const Where = () => <span data-testid="where">{useLocation().pathname}</span>

test("the owner document is a crumb that goes back to it; an ordinary artifact has none", async () => {
  render(<MemoryRouter><ArtifactTitle id="t1" title="Plano · tabela" canRename onList={vi.fn()} heading="h1" parentId="doc1" /><Where /></MemoryRouter>)
  fireEvent.click(await screen.findByRole("button", { name: "Plano" }))
  expect(screen.getByTestId("where").textContent).toBe("/artifacts/doc1")
  cleanup()
  render(<MemoryRouter><ArtifactTitle id="t1" title="Plano · tabela" canRename onList={vi.fn()} heading="h1" /></MemoryRouter>)
  expect(screen.queryByRole("button", { name: "Plano" })).toBeNull()
})
