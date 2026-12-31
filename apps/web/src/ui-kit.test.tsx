// The artifact UI kit of @zorel/ui (spec 044 W1): render, keyboard and accessible names of each component.
import { DocumentIcon } from "@zorel/icons"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import {
  ArtifactCard, ArtifactRow, AvatarStack, FolderCard, FolderRow, Banner, ContextMenu, Drawer, EmptyState, FilterChip, PersonAvatar, PresenceFlag, Splitter, ToolButton, ToolSeparator, Toolbar,
  VersionHistoryDrawer, groupByDay, type VersionItem
} from "@zorel/ui"
import { afterEach, expect, test, vi } from "vitest"

afterEach(cleanup)

test("context menu: rows from data, Enter runs and closes, arrows wrap, Escape closes, disabled is skipped", () => {
  const act = vi.fn()
  const close = vi.fn()
  render(
    <ContextMenu
      at={{ x: 10, y: 10 }} label="Actions" onAction={act} onClose={close}
      entries={[{ type: "section", label: "File" }, { type: "item", id: "open", label: "Open", shortcut: "Enter" }, { type: "item", id: "skip", label: "Skip", disabled: true }, { type: "separator" }, { type: "item", id: "del", label: "Delete", danger: true }]}
    />
  )
  const menu = screen.getByRole("menu", { name: "Actions" })
  const items = screen.getAllByRole("menuitem")
  expect(items.map((i) => i.textContent)).toEqual(["OpenEnter", "Skip", "Delete"])
  expect(document.activeElement).toBe(items[0])
  fireEvent.keyDown(menu, { key: "ArrowDown" })
  expect(document.activeElement).toBe(items[2])
  fireEvent.keyDown(menu, { key: "ArrowDown" })
  expect(document.activeElement).toBe(items[0])
  fireEvent.click(items[2]!)
  expect(act).toHaveBeenCalledWith("del")
  expect(close).toHaveBeenCalled()
  fireEvent.keyDown(menu, { key: "Escape" })
  expect(close).toHaveBeenCalledTimes(2)
  expect(items[2]!.className).toContain("zr-danger")
})

test("splitter: arrow keys change the width within its limits and are named", () => {
  const change = vi.fn()
  render(<Splitter label="Resize" value={300} min={280} max={400} edge="left" onChange={change} />)
  const bar = screen.getByRole("separator", { name: "Resize" })
  expect(bar.getAttribute("aria-valuenow")).toBe("300")
  fireEvent.keyDown(bar, { key: "ArrowLeft" })
  expect(change).toHaveBeenLastCalledWith(332)
  fireEvent.keyDown(bar, { key: "ArrowRight" })
  expect(change).toHaveBeenLastCalledWith(280)
})

test("drawer: named region, close button, Escape closes, resizes with its splitter", () => {
  const close = vi.fn()
  const resize = vi.fn()
  render(<Drawer title="History" label="History panel" closeLabel="Close" resizeLabel="Resize" onClose={close} onResize={resize} footer={<button type="button">Restore</button>}>body</Drawer>)
  const region = screen.getByRole("complementary", { name: "History panel" })
  expect(region.style.width).toBe("360px")
  fireEvent.keyDown(screen.getByRole("separator", { name: "Resize" }), { key: "ArrowLeft" })
  expect(region.style.width).toBe("392px")
  expect(resize).toHaveBeenCalledWith(392)
  const handled = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })
  handled.preventDefault() // a menu inside took it
  fireEvent(region, handled)
  expect(close).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole("button", { name: "Close" }))
  expect(close).toHaveBeenCalledOnce()
  expect(screen.getByText("Restore")).toBeTruthy()
})

test("person avatar and stack: names for assistive tech, overflow bubble", () => {
  render(<PersonAvatar name="Ana Maria Souza" label="Ana Maria Souza" />)
  expect(screen.getByRole("img", { name: "Ana Maria Souza" }).textContent).toBe("AM")
  cleanup()
  render(<AvatarStack label="Participants" max={2} people={[{ kind: "agent", name: "Zorel" }, { kind: "person", name: "Bia" }, { kind: "person", name: "Caio" }]} />)
  const group = screen.getByRole("group", { name: "Participants" })
  expect(group.querySelectorAll("[role=img]").length).toBe(3) // two avatars and the +1 bubble, which is an img so its aria-label is valid
  expect(screen.getByLabelText("+1")).toBeTruthy()
})

test("presence flag: the shape is a class and the name shows", () => {
  const { container } = render(<PresenceFlag name="Bia" shape="cell" color="rose" />)
  expect(container.querySelector(".zr-flag-cell")).toBeTruthy()
  expect(screen.getByText("Bia")).toBeTruthy()
  cleanup()
  expect(render(<PresenceFlag name="Zorel" shape="pointer" />).container.querySelector("svg")).toBeTruthy()
})

test("toolbar: one tab stop, arrows rove, Home and End, aria-pressed on toggles", () => {
  const bold = vi.fn()
  render(
    <Toolbar label="Format">
      <ToolButton label="Undo" onPress={() => {}} />
      <ToolSeparator />
      <ToolButton label="Bold" pressed onPress={bold} />
      <ToolButton label="Italic" pressed={false} onPress={() => {}} />
    </Toolbar>
  )
  const [undo, boldBtn, italic] = screen.getAllByRole("button")
  expect(screen.getByRole("toolbar", { name: "Format" })).toBeTruthy()
  expect([undo, boldBtn, italic].map((b) => b!.tabIndex)).toEqual([0, -1, -1])
  expect(boldBtn!.getAttribute("aria-pressed")).toBe("true")
  expect(italic!.getAttribute("aria-pressed")).toBe("false")
  expect(undo!.hasAttribute("aria-pressed")).toBe(false)
  undo!.focus()
  fireEvent.keyDown(undo!, { key: "ArrowRight" })
  expect(document.activeElement).toBe(boldBtn)
  expect([undo, boldBtn, italic].map((b) => b!.tabIndex)).toEqual([-1, 0, -1])
  fireEvent.keyDown(boldBtn!, { key: "End" })
  expect(document.activeElement).toBe(italic)
  fireEvent.keyDown(italic!, { key: "ArrowRight" })
  expect(document.activeElement).toBe(undo)
  fireEvent.click(boldBtn!)
  expect(bold).toHaveBeenCalledOnce()
})

const rows: VersionItem[] = [
  { id: "3", author: { kind: "agent", name: "Zorel" }, label: "Edited the intro", time: "10:40", day: "Today", current: true },
  { id: "2", author: { kind: "person", name: "Bia" }, label: "Launch draft", time: "09:10", day: "Today", named: true },
  { id: "1", author: { kind: "person", name: "Caio" }, label: "Created", time: "18:00", day: "Yesterday" }
]

test("versions group by day and keep order", () => {
  expect(groupByDay(rows).map((g) => [g.day, g.rows.map((r) => r.id)])).toEqual([["Today", ["3", "2"]], ["Yesterday", ["1"]]])
  expect(groupByDay([])).toEqual([])
})

test("version history: groups, badges, selection, diff slot and footer", () => {
  const select = vi.fn()
  render(
    <VersionHistoryDrawer
      title="History" label="History panel" closeLabel="Close" resizeLabel="Resize" onClose={() => {}} rows={rows} selectedId="2" onSelect={select}
      currentLabel="Current" namedLabel="Named" diff={<p>diff body</p>} footer={<button type="button">Restore</button>}
    />
  )
  expect(screen.getByRole("region", { name: "Today" })).toBeTruthy()
  expect(screen.getByText("Current")).toBeTruthy()
  expect(screen.getByText("Named")).toBeTruthy()
  expect(screen.getByText("diff body")).toBeTruthy()
  const selected = screen.getAllByRole("button").filter((b) => b.getAttribute("aria-current"))
  expect(selected.map((b) => b.textContent)).toEqual([expect.stringContaining("Launch draft")])
  fireEvent.click(screen.getByText("Created"))
  expect(select).toHaveBeenCalledWith("1")
})

test("banner: a status line with an action", () => {
  const act = vi.fn()
  render(<Banner action="Back to current" onAction={act}>Viewing an old version</Banner>)
  expect(screen.getByRole("status").textContent).toContain("Viewing an old version")
  fireEvent.click(screen.getByRole("button", { name: "Back to current" }))
  expect(act).toHaveBeenCalledOnce()
})

test("filter chip: pressed state and count", () => {
  const press = vi.fn()
  render(<FilterChip label="Docs" count={4} selected onPress={press} />)
  const chip = screen.getByRole("button", { name: /^Docs\s*4$/ })
  expect(chip.getAttribute("aria-pressed")).toBe("true")
  fireEvent.click(chip)
  expect(press).toHaveBeenCalledOnce()
})

test("artifact card and row: open, context menu by pointer and by key, facts shown", () => {
  const open = vi.fn()
  const menu = vi.fn()
  const props = { title: "Launch plan", kind: "Doc", kindIcon: DocumentIcon, kindId: "document", avatar: null, owner: "Bia", place: "no channel", time: "today", pill: "Shared", onOpen: open, onMenu: menu }
  for (const Item of [ArtifactCard, ArtifactRow]) {
    const { unmount } = render(<Item {...props} />)
    const button = screen.getByRole("button")
    expect(button.textContent).toContain("Launch plan")
    expect(button.textContent).toContain("Shared")
    expect(button.textContent).toContain("Doc")
    expect(button.getAttribute("data-kind")).toBe("document")
    fireEvent.click(button)
    fireEvent.contextMenu(button, { clientX: 5, clientY: 6 })
    expect(menu).toHaveBeenLastCalledWith(5, 6)
    fireEvent.keyDown(button, { key: "ContextMenu" })
    expect(menu).toHaveBeenCalledTimes(2)
    menu.mockClear()
    unmount()
  }
  expect(open).toHaveBeenCalledTimes(2)
})

test("the artifacts empty scene renders with its title", () => {
  render(<EmptyState scene="artifacts" title="No artifacts yet" />)
  expect(screen.getByText("No artifacts yet")).toBeTruthy()
})

test("a folder row shares the artifact row's frame; card and row show drop state, lock and people glyph", () => {
  const folder = { name: "Plans", kind: "Folder", summary: "3 items", time: "today", avatar: null, owner: "Bia", sharedLabel: "Shared", onOpen: vi.fn() }
  const art = { title: "Plan", kind: "Doc", kindIcon: DocumentIcon, avatar: null, owner: "Bia", place: "x", time: "today", onOpen: vi.fn() }
  const frame = (el: HTMLElement) => el.className.split(" ").filter((c) => !c.startsWith("zr-folder") && !c.startsWith("zr-art-card") && !c.startsWith("zr-art-row")).sort().join(" ")
  for (const [A, F] of [[ArtifactCard, FolderCard], [ArtifactRow, FolderRow]] as const) {
    const a = render(<A {...art} />)
    const artifactFrame = frame(screen.getByRole("button"))
    a.unmount()
    render(<F {...folder} drop="over" locked />)
    const button = screen.getByRole("button")
    if (A === ArtifactRow) expect(frame(button)).toBe(artifactFrame)
    expect(button.getAttribute("data-drop")).toBe("over")
    expect(screen.getByRole("img", { name: "Shared" })).toBeTruthy()
    cleanup()
  }
})
