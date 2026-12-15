// What each menu id does: one table, built from the same ids the menus list. A new menu row is a menu entry and one line here.
import type { ElementType, Point } from "@zorel/board-core"
import type { BoardController } from "./controller"
import { defaultBox, newElement } from "./edit-ops"
import { writeClipboard } from "./export-image"

type Action = (c: BoardController, at: Point) => void

const creators = (types: ReadonlyArray<ElementType>): Record<string, Action> =>
  Object.fromEntries(types.map((t) => [`new:${t}`, (c: BoardController, at: Point) => c.create(newElement(t, defaultBox(t, at), c.newId()))]))

const clip = {
  // A board's JSON first; a picture on the clipboard when the text is not a board's.
  read: async (c: BoardController, replace = false) => {
    const text = await navigator.clipboard?.readText().catch(() => "")
    if (text && (replace ? c.pasteReplace(text) : c.pasteText(text))) return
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
  comment: (c, at) => c.commentOnSelection(at),
  "comment-here": (c, at) => c.commentOn(null, at),
  edit: (c) => c.editSelection(),
  "route-reset": (c) => c.resetRoute(),
  "embed-open": (c) => c.openSource(),
  "embed-refresh": (c) => c.refreshEmbeds(),
  duplicate: (c) => c.duplicateSelection(),
  copy: (c) => writeClipboard(c.copyText()),
  cut: (c) => writeClipboard(c.cutText()),
  paste: (c) => void clip.read(c),
  "paste-replace": (c) => void clip.read(c, true),
  "copy-link": (c) => c.copyLink(),
  "copy-png": (c) => void c.copyPng().catch((e) => console.error("board copy png:", e)),
  "export-png": (c) => void c.exportSelection("png").catch((e) => console.error("board export:", e)),
  "export-svg": (c) => void c.exportSelection("svg").catch((e) => console.error("board export:", e)),
  forward: (c) => c.restackSelection("forward"),
  backward: (c) => c.restackSelection("backward"),
  lock: (c) => c.lockSelection("all"),
  unlock: (c) => c.lockSelection(undefined),
  "unlock-all": (c) => c.unlockAll(),
  "new:image": (c, at) => c.pickImage(at),
  "new:embed": (c, at) => c.pickEmbed(at),
  front: (c) => c.restackSelection("front"),
  back: (c) => c.restackSelection("back"),
  delete: (c) => c.removeSelection(),
  fit: (c) => c.fitAll(),
  ...creators(["note", "text", "rect", "frame"])
}
