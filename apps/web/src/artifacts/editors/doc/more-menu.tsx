// The "…" menu shared by the floating bubble and the dock: its entries as data and the button that opens it.
import type { Editor } from "@tiptap/core"
import { ContextMenu, ToolButton } from "@zorel/ui"
import type { MenuEntry } from "@zorel/client"
import { More } from "@zorel/icons"
import { useRef, useState } from "react"
import { locale } from "@zorel/i18n"
import { menuIcon } from "../../shared/menu-icons"
import { m } from "./messages"

/** Words and characters of the text (the selection, or the whole document), as the "…" menu's header says them. */
export const counts = (text: string) => {
  const words = text.trim() === "" ? 0 : text.trim().split(/\s+/).length
  return { words, chars: text.length }
}
const num = (n: number) => new Intl.NumberFormat(locale()).format(n)

/** The "…" menu as data: the counts, clearing the format, the page width. What adds a block is in the dock's insert menu. */
export const moreEntries = (editor: Editor, wide: boolean): MenuEntry[] => {
  const { from, to, empty } = editor.state.selection
  const { words, chars } = counts(empty ? editor.state.doc.textBetween(0, editor.state.doc.content.size, " ") : editor.state.doc.textBetween(from, to, " "))
  return [
    { type: "section", label: `${words === 1 ? m("wordsOne") : m("countWords", { n: num(words) })} · ${m("countChars", { n: num(chars) })}${empty ? "" : ` (${m("selectionCount")})`}` },
    { type: "item", id: "clear", label: m("clearFormat") },
    { type: "item", id: "wide", label: wide ? m("narrow") : m("widen") }
  ]
}

interface MoreProps {
  editor: Editor
  wide: boolean
  onWide: () => void
  /** Which side of the button the menu opens on; the dock sits low, so its menu opens up. */
  above?: boolean
}

/** The "…" tool and the menu it opens, anchored to the button. */
export function MoreButton({ editor, wide, onWide, above = false }: MoreProps) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  const run: Readonly<Record<string, () => void>> = { clear: () => void editor.chain().focus().unsetAllMarks().run(), wide: onWide }
  return (
    <span ref={box} className="inline-flex">
      <ToolButton icon={More} label={m("moreOptions")} onPress={() => setOpen(true)} />
      {open && box.current && <ContextMenu at={box.current} iconOf={menuIcon} placement={above ? "top-start" : "bottom-start"} label={m("moreOptions")} entries={moreEntries(editor, wide)} onAction={(id) => run[id]?.()} onClose={() => setOpen(false)} />}
    </span>
  )
}
