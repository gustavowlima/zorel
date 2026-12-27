// An svg file drawn as a picture (svg.ts: as an <img>, so nothing in it runs), with the source one toggle away. It is read as
// text: the server never sends an SVG's own bytes from a chat's folder.
import { t } from "@zorel/i18n"
import { CenterSpinner } from "@zorel/ui"
import { useMemo } from "react"
import { useResource } from "../../state/resource"
import { Failed } from "../loaded"
import { ImageViewer } from "./image-viewer"
import { readySvg } from "@zorel/ui/drawing/svg"
import { Unsupported } from "./unsupported"
import type { ViewerProps, ViewerSource } from "./types"

/** The drawing as a source the picture viewer (and a download) takes. */
export const svgSource = (name: string, svg: string, paper = true): ViewerSource => ({ key: svg, name, mime: "image/svg+xml", paper, bytes: async () => new TextEncoder().encode(svg).buffer as ArrayBuffer })

export function SvgViewer({ source, text, size }: ViewerProps) {
  const { state, reload } = useResource(async () => text ?? (source.text ? await source.text() : new TextDecoder().decode(await source.bytes())))
  const shown = text ?? (state.kind === "ready" ? state.data : undefined)
  const drawn = useMemo(() => {
    const svg = shown ? readySvg(shown) : undefined
    return svg && svgSource(source.name, svg)
  }, [shown, source.name])
  if (shown === undefined) return state.kind === "failed" ? <Failed onRetry={reload} detail={state.message} /> : <CenterSpinner label={t("common.loading")} />
  return drawn ? <ImageViewer key={drawn.key} source={drawn} size={size} /> : <Unsupported source={source} reason="cantShow" />
}
