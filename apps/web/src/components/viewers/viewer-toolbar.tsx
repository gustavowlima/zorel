// A small bar for viewers that zoom: Fit, 100%, zoom out, zoom in, and the level shown. The zoom math lives here too, so
// the image viewer (and any later one) steps and clamps the same way.
import { Button, IconButton } from "@zorel/ui"
import { ZoomIn, ZoomOut } from "@zorel/icons"
import { m } from "./messages"

export const MIN_ZOOM = 0.1
export const MAX_ZOOM = 8
const STEP = 1.25

const clamp = (zoom: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom))

/** The next zoom level one step in (`1`) or out (`-1`) from `zoom`, kept inside the limits. */
export const stepZoom = (zoom: number, direction: 1 | -1) => clamp(direction === 1 ? zoom * STEP : zoom / STEP)

/** The scale at which a picture fills `box` without cropping; a small one grows to `largest` at most (a photo stays at 1:1). */
export const fitScale = (natural: { width: number; height: number }, box: { width: number; height: number }, largest = 1) =>
  natural.width && natural.height ? Math.min(largest, box.width / natural.width, box.height / natural.height) : 1

export const percent = (zoom: number) => Math.round(zoom * 100)

/** What a zoom key does: `+`/`=` in, `-` out, `0` back to fit; anything else is not ours. */
export const ZOOM_KEYS: Readonly<Record<string, "in" | "out" | "fit">> = { "=": "in", "+": "in", "-": "out", "0": "fit" }

interface Props {
  /** The level now, as a fraction (1 = 100%). */
  zoom: number
  onFit: () => void
  onActual: () => void
  onZoomOut: () => void
  onZoomIn: () => void
  label: string
}

export function ViewerToolbar({ zoom, onFit, onActual, onZoomOut, onZoomIn, label }: Props) {
  return (
    <div className="flex flex-none items-center gap-1 px-2 py-1" role="toolbar" aria-label={label}>
      <Button variant="ghost" size="sm" className="touch:h-11" onPress={onFit}>{m("fit")}</Button>
      <Button variant="ghost" size="sm" className="touch:h-11" onPress={onActual}>{m("actualSize")}</Button>
      <IconButton className="touch:size-11" icon={ZoomOut} label={m("zoomOut")} onPress={onZoomOut} isDisabled={zoom <= MIN_ZOOM} />
      <IconButton className="touch:size-11" icon={ZoomIn} label={m("zoomIn")} onPress={onZoomIn} isDisabled={zoom >= MAX_ZOOM} />
      <output className="min-w-[4ch] text-small tabular-nums text-fg-muted" aria-label={m("zoomLevel", { percent: percent(zoom) })}>{percent(zoom)}%</output>
    </div>
  )
}
