// The parts every colour picker is made of (an agent's or a folder's colour, the colours of a document): the round swatches that are
// not a colour, and the slider over the hues.
import { Plus } from "@zorel/icons"
import type { CSSProperties } from "react"
import { Slider, SliderThumb, SliderTrack } from "react-aria-components"
import { ofDegree, toHex } from "./hue"

/** The circle of hues from end to end. */
export const HUE_CIRCLE = Array.from({ length: 25 }, (_, i) => toHex(ofDegree(i * 15))).join(", ")
/** The swatch that stands for "no colour": an empty round, with a Ban icon in it. */
export const noColorStyles = "bg-control text-fg-muted inset-ring-1 inset-ring-border-strong"
/** The background of the swatch that opens "a colour of one's own"; its middle is <MoreColors>. */
export const moreColorsBackground = `conic-gradient(${HUE_CIRCLE})`

export function MoreColors({ size = 20 }: { size?: number }) {
  return <span className="grid place-items-center rounded-full bg-raised text-fg-secondary" style={{ width: size, height: size }} aria-hidden><Plus size={Math.round(size * 0.7)} /></span>
}

/** A slider over the hues, in degrees. `onChangeEnd`: let go, or a key pressed. */
export function HueSlider({ label, value, thumb, circle = HUE_CIRCLE, onChange, onChangeEnd }: { label: string; value: number; thumb: string; circle?: string; onChange: (degree: number) => void; onChangeEnd: (degree: number) => void }) {
  return (
    <Slider aria-label={label} minValue={0} maxValue={359} value={value} onChange={onChange} onChangeEnd={onChangeEnd}>
      {/* The knob stops half its width from the ends, so the colours run on past them. */}
      <SliderTrack className="relative mx-2.5 h-5 before:absolute before:inset-y-1 before:-inset-x-2.5 before:rounded-full before:bg-(image:--circle)" style={{ "--circle": `linear-gradient(to right, ${circle})` } as CSSProperties}>
        <SliderThumb className={`top-1/2 ${colorKnobStyles}`} style={{ background: thumb }} />
      </SliderTrack>
    </Slider>
  )
}

/** The knob of a colour control, filled with the colour it stands on. */
export const colorKnobStyles = "size-5 rounded-full border-3 border-primary shadow-knob outline-none transition-[scale] duration-(--dur-fast) data-[dragging]:scale-115 data-[focus-visible]:scale-115 motion-reduce:transition-none"
