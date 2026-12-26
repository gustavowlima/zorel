import { formatBytes, t } from "@zorel/i18n"
import { CenterSpinner, cx } from "@zorel/ui"
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react"
import { Failed } from "../loaded"
import { m } from "./messages"
import type { ViewerProps } from "./types"
import { useBlobUrl } from "./use-blob-url"
import { fitScale, stepZoom, ViewerToolbar, ZOOM_KEYS } from "./viewer-toolbar"

const PAPER = "data-paper:bg-logo-tile"

/** A picture, its file name as alt text: fitted whole by default, zoomed and panned on demand. */
export function ImageViewer({ source, size }: ViewerProps) {
  const { state, reload } = useBlobUrl(source)
  // "fit": the whole picture inside the box; a number: that scale of the picture's own pixels.
  const [zoom, setZoom] = useState<"fit" | number>("fit")
  const [natural, setNatural] = useState<{ width: number; height: number }>()
  const [fit, setFit] = useState(1)
  const vector = source.mime === "image/svg+xml"
  const box = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number; left: number; top: number } | undefined>(undefined)

  const measure = useCallback(() => {
    const el = box.current
    if (el && natural) setFit(fitScale(natural, { width: el.clientWidth - 32, height: el.clientHeight - 32 }, vector ? 4 : 1))
  }, [natural, vector])
  useEffect(() => {
    measure()
    window.addEventListener("resize", measure)
    return () => window.removeEventListener("resize", measure)
  }, [measure])

  const level = zoom === "fit" ? fit : zoom
  const apply = (action: "in" | "out" | "fit") => setZoom(action === "fit" ? "fit" : stepZoom(level, action === "in" ? 1 : -1))

  // Ctrl+wheel zooms (a pinch on a trackpad is one); it needs a non-passive listener to stop the page zooming too.
  const wheel = useRef(apply)
  wheel.current = apply
  useEffect(() => {
    const el = box.current
    if (!el) return
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return
      event.preventDefault()
      wheel.current(event.deltaY < 0 ? "in" : "out")
    }
    el.addEventListener("wheel", onWheel, { passive: false })
    return () => el.removeEventListener("wheel", onWheel)
  }, [state.kind])

  if (state.kind === "loading") return <CenterSpinner label={t("common.loading")} />
  if (state.kind === "failed") return <Failed onRetry={reload} detail={state.message} />

  const onKeyDown = (event: KeyboardEvent) => {
    const action = event.metaKey || event.ctrlKey ? ZOOM_KEYS[event.key] : undefined
    if (!action) return
    event.preventDefault()
    apply(action)
  }
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    const el = event.currentTarget
    if (zoom === "fit" || event.button !== 0) return
    drag.current = { x: event.clientX, y: event.clientY, left: el.scrollLeft, top: el.scrollTop }
    el.setPointerCapture(event.pointerId)
  }
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const start = drag.current
    if (!start) return
    event.currentTarget.scrollLeft = start.left - (event.clientX - start.x)
    event.currentTarget.scrollTop = start.top - (event.clientY - start.y)
  }
  const info = [natural ? m("imageInfo", natural) : "", size !== undefined ? formatBytes(size) : ""].filter(Boolean).join(" · ")

  return (
    <div className="flex min-h-0 w-full flex-1 flex-col">
      <ViewerToolbar
        label={m("imageTools")}
        zoom={level}
        onFit={() => apply("fit")}
        onActual={() => setZoom(1)}
        onZoomOut={() => apply("out")}
        onZoomIn={() => apply("in")}
      />
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset brings form styling; this only names the zoomable picture area. */}
      <div
        ref={box}
        role="group"
        aria-label={source.name}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the viewer takes focus so its zoom keys and panning work.
        tabIndex={0}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={() => (drag.current = undefined)}
        onPointerCancel={() => (drag.current = undefined)}
        // A flex box with `m-auto` on the picture: centred when it fits, scrollable from its start edge when it does not.
        className={zoom === "fit" ? "flex min-h-0 flex-1 overflow-hidden p-4" : "flex min-h-0 flex-1 cursor-grab overflow-auto p-4 active:cursor-grabbing"}
      >
        <img
          src={state.data}
          alt={source.name}
          draggable={false}
          onLoad={(event) => setNatural({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
          className={zoom === "fit" ? cx(PAPER, "m-auto max-h-full max-w-full rounded-tag object-contain") : cx(PAPER, "m-auto max-w-none flex-none rounded-tag")}
          data-paper={source.paper || undefined}
          style={(zoom === "fit" && !vector) || !natural ? undefined : { width: natural.width * level, height: natural.height * level }}
        />
      </div>
      {info && <p className="m-0 flex-none border-t border-border px-3 py-1 text-small tabular-nums text-fg-muted">{info}</p>}
    </div>
  )
}
