import { useState } from "react"
import { Dialog, DialogTrigger, Input, Popover, Radio, RadioGroup } from "react-aria-components"
import { Plus } from "@zorel/icons"
import { AgentFace, HUES, hueColor } from "./agent-face.tsx"
import { Button } from "./button.tsx"
import { fit, parseRgb, readTyped, strip, toHex } from "./hue.ts"
import { cx } from "../cx.ts"
import { inputStyles, popoverStyles } from "./looks.ts"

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
  use: string
}

export interface ColorPickProps {
  /** The stored colour: a hue's key, a lower-case `#rrggbb`, or none (the hue of the agent's place). */
  value: string | null | undefined
  onChange: (value: string) => void
  labels: ColorPickLabels
}

const STRIP = 24
const SWATCH = "zr-swatch inline-flex size-6 min-w-6 cursor-default items-center justify-center rounded-full border-0 p-0 outline-none transition-colors duration-(--dur-fast) data-[selected]:ring-2 data-[selected]:ring-fg data-[selected]:ring-offset-2 data-[selected]:ring-offset-surface motion-reduce:transition-none"
const isNamed = (value: string | null | undefined): value is (typeof HUES)[number] => HUES.includes(value as (typeof HUES)[number])

/** The colour picker: the twelve named hues as round swatches (one radio group, ←/→ move, Enter or Space pick), a colour of
 *  one's own when chosen, and "+", which opens a small popover with a preview face, a hue strip and a #rrggbb field. What is
 *  typed is fitted into the hues' family so the face's eyes stay readable, and the popover says so. */
export function ColorPick({ value, onChange, labels }: ColorPickProps) {
  const custom = value && !isNamed(value) && parseRgb(value) ? value : undefined
  const swatches = [...HUES.map((key) => ({ key, name: labels.hues[key] })), ...(custom ? [{ key: custom, name: labels.customNamed(custom) }] : [])]
  return (
    <div className="zr-colorpick flex flex-wrap items-center gap-2">
      <RadioGroup aria-label={labels.group} orientation="horizontal" value={value ?? ""} onChange={onChange} className="zr-colorpick-group flex flex-wrap gap-2">
        {swatches.map((swatch) => (
          <Radio key={swatch.key} value={swatch.key} aria-label={swatch.name} className={SWATCH} style={{ background: hueColor(swatch.key) }} />
        ))}
      </RadioGroup>
      <DialogTrigger>
        <Button variant="ghost" aria-label={labels.custom} className={cx(SWATCH, "zr-swatch-plus bg-control text-fg-secondary data-[hovered]:bg-control")}>
          <Plus size={16} aria-hidden />
        </Button>
        <Popover className={cx(popoverStyles, "zr-colorpick-pop p-3")} placement="bottom start">
          <Dialog aria-label={labels.custom} className="zr-colorpick-panel flex w-72 flex-col gap-3 outline-none">
            {({ close }) => <CustomColor start={custom} labels={labels} onUse={(hex) => { onChange(hex); close() }} />}
          </Dialog>
        </Popover>
      </DialogTrigger>
    </div>
  )
}

function CustomColor({ start, labels, onUse }: { start: string | undefined; labels: ColorPickLabels; onUse: (hex: string) => void }) {
  const [typed, setTyped] = useState(start ?? "")
  const { rgb, invalid } = readTyped(typed)
  const raw = parseRgb(typed)
  const note = invalid ? labels.hexInvalid : rgb && raw && toHex(raw) !== toHex(rgb) ? labels.fitted(toHex(rgb)) : rgb ? toHex(rgb) : ""
  const apply = () => rgb && onUse(toHex(rgb))
  return (
    <div className="zr-colorpick-custom flex flex-col gap-3">
      <div className="zr-colorpick-preview flex items-center gap-3">
        <AgentFace color={rgb ? toHex(rgb) : "lavender"} size={40} />
        <div>
          <div className="zr-colorpick-title font-medium">{labels.custom}</div>
          <div className={cx("zr-colorpick-note text-small text-fg-muted", invalid && "text-danger")}>{note}</div>
        </div>
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would bring a legend and its own box model to a plain swatch strip */}
      <div role="group" aria-label={labels.hue} className="zr-colorpick-strip flex h-5 overflow-hidden rounded-full [&>button]:flex-1 [&>button]:cursor-default [&>button]:border-0 [&>button]:p-0 [&>button]:outline-none">
        {strip(STRIP).map((slice) => (
          <button key={toHex(slice)} type="button" aria-label={toHex(slice)} style={{ background: toHex(slice) }} onClick={() => setTyped(toHex(fit(slice)))} />
        ))}
      </div>
      <div className="zr-colorpick-row flex items-center gap-2">
        <Input
          aria-label={labels.hex}
          aria-invalid={invalid || undefined}
          className={cx(inputStyles(), "zr-colorpick-hex min-w-0 flex-1 [font-family:var(--font-mono,monospace)]")}
          value={typed}
          placeholder="#rrggbb"
          autoFocus
          onChange={(event) => setTyped(event.target.value)}
          onKeyDown={(event) => event.key === "Enter" && apply()}
        />
        <Button variant="primary" size="sm" isDisabled={!rgb} onPress={apply}>{labels.use}</Button>
      </div>
    </div>
  )
}
