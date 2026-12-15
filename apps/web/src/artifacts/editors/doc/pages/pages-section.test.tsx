import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { setLocale } from "@zorel/i18n"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { PagesNav, type PagesNavProps } from "./pages-section"

beforeEach(() => setLocale("en"))
afterEach(cleanup)

const nav = (over: Partial<PagesNavProps> = {}): PagesNavProps => ({
  pages: { pages: [{ id: "default", title: "One" }, { id: "p2", title: "Two" }], active: { id: "default", title: "One" }, setActive: vi.fn(), outline: () => [], add: vi.fn(), rename: vi.fn(), remove: vi.fn(), move: vi.fn(), duplicate: vi.fn() } as never,
  actions: { renaming: null, copied: false, run: vi.fn(), finishRename: vi.fn(), dialogs: null },
  canEdit: true,
  headings: [{ id: "h1", level: 1, text: "Intro" }] as never,
  activeHeading: "h1",
  onGo: vi.fn(),
  ...over
})

test("the lists show the pages with their sections; a section click goes to that page's block", () => {
  const props = nav()
  const { container } = render(<PagesNav {...props} />)
  expect(container.querySelectorAll("[data-part=page-row]").length).toBe(2)
  // The open page starts expanded: its sections show under it, and a click goes to the section of that page.
  fireEvent.click(screen.getByRole("button", { name: "Intro" }))
  expect(props.onGo).toHaveBeenCalledWith("default", "h1")
})

test("a reader without edit rights sees the lists without new-page", () => {
  render(<PagesNav {...nav({ canEdit: false })} />)
  expect(screen.queryByRole("button", { name: "New page" })).toBeNull()
})
