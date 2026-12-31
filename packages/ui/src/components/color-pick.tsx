import { useState } from "react"
import { Button as AriaButton, Dialog, DialogTrigger, Input, Popover, Radio, RadioGroup } from "react-aria-components"
import { Ban, Check } from "@zorel/icons"
import { HUES, hueColor } from "./agent-face"
import { degreeOf, HUES_IN_ORDER, ofDegree, parseRgb, readTyped, toHex } from "./hue"
import { HueSlider, MoreColors, moreColorsBackground, noColorStyles } from "./swatch"
import { cx } from "../cx"
import { inputStyles, popoverStyles } from "./looks"

/** The words the picker shows, from the catalog (this package has no i18n of its own). */
export interface ColorPickLabels {
  /** The group's name for assistive tech ("Colour"). */
  group: string
  /** Each named hue's name, by key ("lavender"). */
  hues: Record<(typeof HUES)[number], string>
  custom: string
  customNamed: (hex: string) => string
  hue: string
  hex: string
  hexInvalid: string
  fitted: (hex: string) => string
}

export interface ColorPickProps {
  /** The stored colour: a hue's key, a lower-case `#rrggbb`, or none (the hue of the agent's place). */
  value: string | null | undefined
  onChange: (value: string) => void
  /** Set: "no colour" is a choice too, the first swatch. Fourteen in all, so they stand in two rows of seven. */
  none?: { label: string; onPick: () => void }
  labels: ColorPickLabels
}

const SWATCH = "zr-swatch relative inline-flex size-7 min-w-7 touch:size-9 cursor-default items-center justify-center rounded-full border-0 p-0 text-canvas outline-none transition-[scale] duration-(--dur-fast) data-[hovered]:scale-110 data-[pressed]:scale-95 motion-reduce:transition-none"
const NONE = "none"
const isNamed = (value: string | null | undefined): value is (typeof HUES)[number] => HUES.includes(value as (typeof HUES)[number])

/** The colour picker: the twelve named hues in the order of the rainbow (one radio group, ←/→ move, Space picks) with a check on the
 *  chosen one, and a last swatch for a colour of one's own, which opens a slider over the hues and a #rrggbb field. What is
 *  typed is fitted into the hues' family so a face stays readable, and the popover says so. Everything applies as it is picked. */
export function ColorPick({ value, onChange, none, labels }: ColorPickProps) {
  const custom = value && !isNamed(value) && parseRgb(value) ? value : undefined
  return (
    <div className={cx("zr-colorpick", none ? "grid grid-cols-[repeat(7,auto)] justify-between gap-y-3 [&_.zr-swatch]:size-9" : "flex flex-wrap items-center gap-2.5")}>
      <RadioGroup aria-label={labels.group} orientation="horizontal" value={custom ? "" : (value ?? (none ? NONE : ""))} onChange={(next) => next === NONE ? none?.onPick() : onChange(next)} className="zr-colorpick-group contents">
        {none && (
          <Radio value={NONE} aria-label={none.label} className={cx(SWATCH, noColorStyles, "data-[selected]:text-fg")}>
            {({ isSelected }) => isSelected ? <Check size={16} aria-hidden /> : <Ban size={16} aria-hidden />}
          </Radio>
        )}
        {HUES_IN_ORDER.map((key) => (
          <Radio key={key} value={key} aria-label={labels.hues[key]} className={SWATCH} style={{ background: hueColor(key) }}>
            {({ isSelected }) => isSelected && <Check size={16} aria-hidden />}
          </Radio>
        ))}
      </RadioGroup>
      <DialogTrigger>
        <AriaButton aria-label={custom ? labels.customNamed(custom) : labels.custom} className={SWATCH} style={{ background: custom ?? moreColorsBackground }}>
          {custom ? <Check size={16} aria-hidden /> : <MoreColors />}
        </AriaButton>
        <Popover className={cx(popoverStyles, "zr-colorpick-pop p-4")} placement="bottom end">
          <Dialog aria-label={labels.custom} className="zr-colorpick-panel w-60 outline-none">
            <CustomColor value={value} labels={labels} onPick={onChange} />
          </Dialog>
        </Popover>
      </DialogTrigger>
    </div>
  )
}

function CustomColor({ value, labels, onPick }: { value: string | null | undefined; labels: ColorPickLabels; onPick: (hex: string) => void }) {
  const [degree, setDegree] = useState(() => degreeOf(value))
  const [typed, setTyped] = useState(value?.startsWith("#") ? value : "")
  const { rgb, invalid } = readTyped(typed)
  const raw = parseRgb(typed)
  const note = invalid ? labels.hexInvalid : rgb && raw && toHex(raw) !== toHex(rgb) ? labels.fitted(toHex(rgb)) : ""
  const slide = (next: number) => {
    setDegree(next)
    setTyped(toHex(ofDegree(next)))
  }
  const apply = () => {
    if (!rgb || toHex(rgb) === value) return
    setDegree(degreeOf(toHex(rgb)))
    onPick(toHex(rgb))
  }
  return (
    <div className="zr-colorpick-custom flex flex-col gap-4">
      <div className="text-body-sm font-medium">{labels.custom}</div>
      <HueSlider label={labels.hue} value={degree} thumb={toHex(ofDegree(degree))} onChange={slide} onChangeEnd={(next) => onPick(toHex(ofDegree(next)))} />
      <div className="flex flex-col gap-1.5">
        <Input
          aria-label={labels.hex}
          aria-invalid={invalid || undefined}
          className={cx(inputStyles(), "zr-colorpick-hex w-full font-mono text-body-sm")}
          value={typed}
          placeholder="#rrggbb"
          onChange={(event) => setTyped(event.target.value)}
          onBlur={apply}
          onKeyDown={(event) => event.key === "Enter" && apply()}
        />
        {note && <div className={cx("zr-colorpick-note text-small text-fg-muted", invalid && "text-danger")}>{note}</div>}
      </div>
    </div>
  )
}
