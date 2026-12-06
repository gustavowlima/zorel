// Font family and size pickers of the toolbar. The options are doc-core's allow-lists: what is offered is what the
// Markdown snapshot can keep (rich.ts).
import type { Editor } from "@tiptap/core"
import { FONT_FAMILIES, FONT_SIZES } from "@zorel/doc-core"
import { Select } from "@zorel/ui"
import { m } from "./messages"

const DEFAULT = "default"

/** The text style under the caret: its family and size, null when none is set. */
export const fontOf = (editor: Editor): { family: string | null; size: string | null } => {
  const { fontFamily, fontSize } = editor.getAttributes("textStyle") as { fontFamily?: string | null; fontSize?: string | null }
  return { family: fontFamily ?? null, size: fontSize ?? null }
}

export function FontTools({ editor, family, size }: { editor: Editor; family: string | null; size: string | null }) {
  const chain = () => editor.chain().focus()
  return (
    <>
      <Select
        size="sm"
        label={m("fontFamily")}
        value={family && (FONT_FAMILIES as readonly string[]).includes(family) ? family : DEFAULT}
        options={[{ id: DEFAULT, label: m("fontDefault") }, ...FONT_FAMILIES.map((each) => ({ id: each, label: each }))]}
        onChange={(id) => void (id === DEFAULT ? chain().unsetFontFamily() : chain().setFontFamily(id)).run()}
      />
      <Select
        size="sm"
        label={m("fontSize")}
        value={size && FONT_SIZES.some((each) => `${each}px` === size) ? size : DEFAULT}
        options={[{ id: DEFAULT, label: m("fontDefault") }, ...FONT_SIZES.map((each) => ({ id: `${each}px`, label: String(each) }))]}
        onChange={(id) => void (id === DEFAULT ? chain().unsetFontSize() : chain().setFontSize(id)).run()}
      />
    </>
  )
}
