// Edits one option: its name, its colour (the shared colour picker's palette, inline) and a delete that says how many
// records it will empty. Used by the select editor and by the field panel. Deleting asks inline (no dialog: a dialog opened
// from a panel would count as a press outside it).
import { Button, IconButton } from "@zorel/ui"
import type { Option } from "@zorel/table-core"
import { OPTION_COLORS } from "@zorel/table-core"
import { ArrowLeft, Trash } from "@zorel/icons"
import { useState, type KeyboardEvent } from "react"
import { ColorPicker, labelsFor } from "../../shared/color-picker"
import { m } from "./messages"
import { PanelActions, PanelBody, PanelError, PanelHead, PanelLabel, PanelTitle, PickSearch } from "./panel-parts"
import type { OptionApi } from "./options"

const nameOf = (id: string) => m(`color_${id}` as "color_gray")
const cssOf = (id: string) => `var(--palette-c-${id})`

export function OptionEdit({ option, options, onBack }: { option: Option; options: OptionApi; onBack: () => void }) {
  const [label, setLabel] = useState(option.label)
  const [bad, setBad] = useState(false)
  const [asking, setAsking] = useState(false)
  const used = options.use(option.id)

  const rename = () => {
    const next = label.trim()
    if (!next || next === option.label) return setLabel(option.label)
    // The table refuses a name another option has: say so and keep what was there.
    setBad(!options.edit(option.id, { label: next }))
  }
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Enter") return
    e.preventDefault()
    e.stopPropagation()
    rename()
  }
  return (
    <PanelBody>
      <PanelHead>
        <IconButton icon={ArrowLeft} label={m("back")} size="xs" onPress={onBack} />
        <PanelTitle>{option.label}</PanelTitle>
      </PanelHead>
      <PickSearch aria-label={m("optionName")} aria-invalid={bad || undefined} value={label} onChange={(e) => { setLabel(e.target.value); setBad(false) }} onBlur={rename} onKeyDown={onKeyDown} />
      {bad && <PanelError>{m("optionDuplicate")}</PanelError>}
      <PanelLabel>{m("optionColor")}</PanelLabel>
      <ColorPicker value={option.color} onChange={(color) => options.edit(option.id, { color })} nameOf={nameOf} cssOf={cssOf} labels={labelsFor(m("colorTitle"))}>
        <ColorPicker.Inline>
          <ColorPicker.Palette label={m("colorPalette")} rows={[OPTION_COLORS]} rainbow={false} />
        </ColorPicker.Inline>
      </ColorPicker>
      {asking ? (
        <div className="flex flex-col gap-2 rounded-inset bg-danger-soft p-2 text-small">
          <p className="m-0">{used ? m("optionDeleteBody", { n: used }) : m("optionDeleteUnused")}</p>
          <PanelActions>
            <Button variant="ghost" size="sm" onPress={() => setAsking(false)}>{m("cancel")}</Button>
            <Button variant="danger" size="sm" onPress={() => { options.remove(option.id); onBack() }}>{m("deleteAction")}</Button>
          </PanelActions>
        </div>
      ) : (
        <Button variant="ghost" size="sm" className="self-start" onPress={() => (used ? setAsking(true) : (options.remove(option.id), onBack()))}>
          <Trash size={14} aria-hidden />
          {m("optionDelete")}
        </Button>
      )}
    </PanelBody>
  )
}
