// A code block that is a drawing (an SVG, a Mermaid diagram): the drawing first, its code one click away, with copy, download and
// a large view to zoom. What can't be drawn shows its code and says so.
import { t } from "@zorel/i18n"
import { Check, Copy, Download, Maximize } from "@zorel/icons"
import { CenterSpinner, Dialog, DialogHeader, IconButton, Segmented } from "@zorel/ui"
import { type ReactNode, useEffect, useMemo, useState } from "react"
import { downloadSource } from "./download-source"
import { ImageViewer } from "./image-viewer"
import { drawMermaid } from "./mermaid"
import { m } from "./messages"
import { looksLikeSvg, readySvg, svgTitle, svgUrl } from "./svg"
import { svgSource } from "./svg-viewer"

export type DrawingKind = "svg" | "mermaid"

const LOOKS: Record<DrawingKind, { name: string; title: "drawing" | "diagram"; draw: (text: string) => Promise<string> }> = {
  svg: { name: "SVG", title: "drawing", draw: async (text) => readySvg(text) ?? Promise.reject(new Error("not a valid svg")) },
  mermaid: { name: "Mermaid", title: "diagram", draw: drawMermaid }
}

/** What a finished block draws: Mermaid by its name, an SVG by its content (it comes as `svg`, `xml` or `html`). */
export const drawingOf = (language: string | undefined, text: string): DrawingKind | undefined => (language?.toLowerCase() === "mermaid" ? "mermaid" : looksLikeSvg(text) ? "svg" : undefined)

type Drawn = { kind: "loading" } | { kind: "failed" } | { kind: "ready"; svg: string }

function useDrawn(kind: DrawingKind, text: string): Drawn {
  const [drawn, setDrawn] = useState<Drawn>({ kind: "loading" })
  useEffect(() => {
    let current = true
    LOOKS[kind].draw(text).then(
      (svg) => current && setDrawn({ kind: "ready", svg }),
      (error: unknown) => {
        console.warn("drawing:", error)
        if (current) setDrawn({ kind: "failed" })
      }
    )
    return () => {
      current = false
    }
  }, [kind, text])
  return drawn
}

/** `code`: the block's own code view. */
export function DrawingBlock({ kind, text, copied, onCopy, code }: { kind: DrawingKind; text: string; copied: boolean; onCopy: () => void; code: ReactNode }) {
  const drawn = useDrawn(kind, text)
  const [view, setView] = useState("preview")
  const [large, setLarge] = useState(false)
  const svg = drawn.kind === "ready" ? drawn.svg : undefined
  const title = useMemo(() => (svg && svgTitle(svg)) || m(LOOKS[kind].title), [svg, kind])
  const source = useMemo(() => svg && svgSource(`${title.replace(/[^\p{L}\p{N} _-]/gu, "").trim().slice(0, 60) || kind}.svg`, svg, kind === "svg"), [svg, title, kind])
  return (
    <div className="w-full overflow-hidden rounded-block border border-border bg-code">
      <div className="flex min-h-(--control-h) flex-wrap items-center gap-1 border-b border-border py-1 pr-1.5 pl-3 text-small text-fg-muted">
        <span className="mr-auto">{LOOKS[kind].name}</span>
        {source && <Segmented label={m("drawingView")} value={view} onChange={setView} options={[{ id: "preview", label: m("drawingPreview") }, { id: "code", label: m("drawingCode") }]} />}
        <IconButton icon={copied ? Check : Copy} label={copied ? t("common.copied") : t("common.copy")} onPress={onCopy} />
        {source && <IconButton icon={Download} label={m("download")} onPress={() => void downloadSource(source)} />}
        {source && <IconButton icon={Maximize} label={m("expand")} onPress={() => setLarge(true)} />}
      </div>
      {drawn.kind === "loading" && <div className="grid h-40 place-items-center"><CenterSpinner label={t("common.loading")} /></div>}
      {drawn.kind === "failed" && <p role="status" className="m-0 px-3 pt-2 text-small text-fg-muted">{m("cantDraw")}</p>}
      {svg && view === "preview" ? (
        <div className={kind === "svg" ? "flex bg-logo-tile p-4" : "flex bg-surface p-4"}>
          <img src={svgUrl(svg)} alt={title} className="m-auto block h-auto max-h-110 min-h-24 max-w-full object-contain" />
        </div>
      ) : (
        drawn.kind !== "loading" && code
      )}
      {source && (
        <Dialog title={title} isOpen={large} onClose={() => setLarge(false)} width={1200} header={(heading) => <DialogHeader title={heading} closeLabel={t("common.close")} onClose={() => setLarge(false)} />}>
          <div className="flex h-[calc(100dvh-10rem)] overflow-hidden rounded-block border border-border"><ImageViewer source={source} /></div>
        </Dialog>
      )}
    </div>
  )
}
