// The "…" menu shared by the floating bubble and the dock: its entries as data, what each id does, and the button that opens it.
import type { Editor } from "@tiptap/core"
import type { FieldKind } from "@zorel/doc-core"
import { ContextMenu, ToolButton } from "@zorel/ui"
import type { MenuEntry } from "@zorel/client"
import { More } from "@zorel/icons"
import { useRef, useState } from "react"
import { locale } from "@zorel/i18n"
import { menuIcon } from "../../shared/menu-icons"
import { COMMANDS, type CommandId, insertTable } from "./commands"
import { fieldText } from "../../shell/field-text"
import type { ArtifactFacts } from "../../shell/types"
import { m } from "./messages"
import { chordOf } from "./shortcuts"
import type { Panel } from "./panels"

type Key = Parameters<typeof m>[0]

const DATES: ReadonlyArray<readonly [id: string, title: Key, field: FieldKind]> = [
  ["field:updatedAt", "infoUpdated", "updatedAt"],
  ["field:createdAt", "infoCreated", "createdAt"],
  ["field:today", "infoToday", "today"]
]

/** Words and characters of the text (the selection, or the whole document), as the "…" menu's header says them. */
export const counts = (text: string) => {
  const words = text.trim() === "" ? 0 : text.trim().split(/\s+/).length
  return { words, chars: text.length }
}
const num = (n: number) => new Intl.NumberFormat(locale()).format(n)

const item = (id: string, label: string, extra: { disabled?: boolean } = {}): MenuEntry => ({ type: "item", id, label, ...(chordOf(id) && { shortcut: chordOf(id) }), ...extra })
const SEP: MenuEntry = { type: "separator" }

/** The "…" menu as data: counts, lists, blocks, dates, inline code and clearing, the page width. */
export const moreEntries = (editor: Editor, facts: ArtifactFacts, wide: boolean): MenuEntry[] => {
  const { from, to, empty } = editor.state.selection
  const { words, chars } = counts(empty ? editor.state.doc.textBetween(0, editor.state.doc.content.size, " ") : editor.state.doc.textBetween(from, to, " "))
  const dates = DATES.filter(([, , field]) => fieldText(field, facts) !== undefined).map(([id, title]) => item(id, m(title)))
  return [
    { type: "section", label: `${words === 1 ? m("wordsOne") : m("countWords", { n: num(words) })} · ${m("countChars", { n: num(chars) })}${empty ? "" : ` (${m("selectionCount")})`}` },
    item("bullets", m("bullets")),
    item("numbers", m("numbers")),
    item("tasks", m("tasks")),
    SEP,
    item("codeBlock", m("codeBlock")),
    item("details", m("details")),
    item("rule", m("rule")),
    item("table", m("table")),
    item("image", m("image")),
    ...(dates.length ? [SEP, { type: "section", label: m("groupDates") } as MenuEntry, ...dates] : []),
    SEP,
    item("clear", m("clearFormat")),
    SEP,
    item("wide", wide ? m("narrow") : m("widen"))
  ]
}

/** Everything the "…" menu (and the dock) can do, by id. */
export const runnerFor = (editor: Editor, opts: { onPanel: (panel: Panel) => void; onWide: () => void }): Record<string, () => void> => ({
  ...Object.fromEntries(Object.keys(COMMANDS).map((id) => [id, () => COMMANDS[id as CommandId].run(editor)])),
  table: () => insertTable(editor),
  image: () => opts.onPanel("image"),
  clear: () => void editor.chain().focus().unsetAllMarks().run(),
  wide: opts.onWide,
  ...Object.fromEntries(DATES.map(([id, , field]) => [id, () => void editor.chain().focus().insertContent({ type: "field", attrs: { kind: field } }).run()]))
})

interface MoreProps {
  editor: Editor
  facts: () => ArtifactFacts
  wide: boolean
  onPanel: (panel: Panel) => void
  onWide: () => void
  /** Which side of the button the menu opens on; the dock sits low, so its menu opens up. */
  above?: boolean
}

/** The "…" tool and the menu it opens, anchored to the button. */
export function MoreButton({ editor, facts, wide, onPanel, onWide, above = false }: MoreProps) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  const run = runnerFor(editor, { onPanel, onWide })
  return (
    <span ref={box} className="inline-flex">
      <ToolButton icon={More} label={m("moreOptions")} onPress={() => setOpen(true)} />
      {open && box.current && <ContextMenu at={box.current} iconOf={menuIcon} placement={above ? "top-start" : "bottom-start"} label={m("moreOptions")} entries={moreEntries(editor, facts(), wide)} onAction={(id) => run[id]?.()} onClose={() => setOpen(false)} />}
    </span>
  )
}
