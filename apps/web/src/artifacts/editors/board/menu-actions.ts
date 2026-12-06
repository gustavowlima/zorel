// What each menu id does: one table, built from the same ids the menus list. A new menu row is a menu entry and one line here.
import { COLORS, type ElementType, type Point } from "@zorel/board-core"
import type { BoardController } from "./controller"
import { defaultBox, newElement } from "./edit-ops"

type Action = (c: BoardController, at: Point) => void

const creators = (types: ReadonlyArray<ElementType>): Record<string, Action> =>
  Object.fromEntries(types.map((t) => [`new:${t}`, (c: BoardController, at: Point) => c.create(newElement(t, defaultBox(t, at), c.newId()))]))

const clip = {
  write: (text: string | null) => { if (text) void navigator.clipboard?.writeText(text).catch(() => undefined) },
  // A board's JSON first; a picture on the clipboard when the text is not a board's.
  read: async (c: BoardController) => {
    const text = await navigator.clipboard?.readText().catch(() => "")
    if (text && c.pasteText(text)) return
    const items = await navigator.clipboard?.read?.().catch(() => []) ?? []
    const files: File[] = []
    for (const item of items) {
      const type = item.types.find((t) => t.startsWith("image/"))
      if (type) files.push(new File([await item.getType(type)], "image", { type }))
    }
    if (files.length) await c.addImages(files)
  }
}

export const MENU_ACTIONS: Readonly<Record<string, Action>> = {
  ask: (c) => c.select(c.selection), // re-sends the selection to the shell, which holds the chat panel
  edit: (c) => c.editSelection(),
  duplicate: (c) => c.duplicateSelection(),
  copy: (c) => clip.write(c.copyText()),
  cut: (c) => clip.write(c.cutText()),
  paste: (c) => void clip.read(c),
  "new:image": (c, at) => c.pickImage(at),
  front: (c) => c.restackSelection("front"),
  back: (c) => c.restackSelection("back"),
  delete: (c) => c.removeSelection(),
  fit: (c) => c.fitAll(),
  ...creators(["note", "text", "rect", "frame"]),
  ...Object.fromEntries(Object.keys(COLORS).map((color) => [`color:${color}`, (c: BoardController) => c.colorSelection(color)]))
}
