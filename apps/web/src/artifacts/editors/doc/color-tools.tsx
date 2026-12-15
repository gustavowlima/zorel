// The two colour tools of the doc, text colour and highlight: the shared picker over the editor's textStyle mark, one component
// for the bubble and the dock. The colours used here come from the document's own marks; the recents are the person's (kind "doc").
import type { Editor } from "@tiptap/core"
import { useEditorState } from "@tiptap/react"
import { TextColor, Highlighter, type ZIcon } from "@zorel/icons"
import { ColorPicker, labelsFor, NONE, useRecents } from "../../shared/color-picker"
import { cssOf, nameOf, PALETTE_ROWS, usedColors, type ColorMark } from "./colors"
import { m } from "./messages"

interface Tool { readonly mark: ColorMark; readonly icon: ZIcon; readonly label: "textColor" | "highlight"; readonly set: (e: Editor, hex: string) => boolean; readonly unset: (e: Editor) => boolean }
const TOOLS: Readonly<Record<"textColor" | "highlight", Tool>> = {
  textColor: { mark: "color", icon: TextColor, label: "textColor", set: (e, hex) => e.chain().focus().setColor(hex).run(), unset: (e) => e.chain().focus().unsetColor().run() },
  highlight: { mark: "backgroundColor", icon: Highlighter, label: "highlight", set: (e, hex) => e.chain().focus().setBackgroundColor(hex).run(), unset: (e) => e.chain().focus().unsetBackgroundColor().run() }
}

/** A colour tool of the editor: a glyph trigger and the picker panel. `tool` picks text colour or highlight. */
export function ColorTool({ editor, tool }: { editor: Editor; tool: keyof typeof TOOLS }) {
  const t = TOOLS[tool]
  const [recents, remember] = useRecents("doc")
  const state = useEditorState({ editor, selector: ({ editor: current }) => ({ value: String(current.getAttributes("textStyle")[t.mark] ?? NONE), used: usedColors(current.state.doc, t.mark).join(",") }) })
  const used = state.used ? state.used.split(",") : []
  const label = m(t.label)
  return (
    <ColorPicker value={state.value} onChange={(v) => void (v === NONE ? t.unset(editor) : t.set(editor, v))} onCustom={remember} nameOf={nameOf} cssOf={cssOf} labels={labelsFor(label)}>
      <ColorPicker.Trigger icon={t.icon} />
      <ColorPicker.StandardPanel rows={PALETTE_ROWS} used={used} recents={recents} usedLabel={m("usedColors")} />
    </ColorPicker>
  )
}
