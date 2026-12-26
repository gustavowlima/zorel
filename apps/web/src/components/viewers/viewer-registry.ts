// Which viewer shows which kind (spec 043 §2): one table, no chains. Light viewers load with the app; the heavy one is
// lazy. A kind with no entry (fences that are not files) shows the "can't show" state.
import type { ContentKind } from "@zorel/client"
import type { ComponentType } from "react"
import { HtmlViewer } from "./html-viewer"
import { ImageViewer } from "./image-viewer"
import { MarkdownViewer } from "./markdown-viewer"
import { MediaViewer } from "./media-viewer"
import { PdfViewer } from "./pdf-viewer"
import { SvgViewer } from "./svg-viewer"
import { TextViewer } from "./text-viewer"
import type { ViewerProps } from "./types"

type Body = { view: ComponentType<ViewerProps> } | { load: () => Promise<{ default: ComponentType<ViewerProps> }> }
/** `toggle`: a host that has an editor shows this view beside it, behind a two-way switch named by the label key. */
export type ViewerEntry = Body & { toggle?: "rendered" | "table" }

const sheet = { load: () => import("./sheet-viewer") }

export const VIEWERS: Readonly<Record<ContentKind, ViewerEntry | undefined>> = {
  text: { view: TextViewer },
  code: { view: TextViewer },
  html: { view: HtmlViewer, toggle: "rendered" },
  svg: { view: SvgViewer, toggle: "rendered" },
  markdown: { view: MarkdownViewer, toggle: "rendered" },
  image: { view: ImageViewer },
  audio: { view: MediaViewer },
  video: { view: MediaViewer },
  csv: { ...sheet, toggle: "table" },
  sheet,
  pdf: { view: PdfViewer },
  mermaid: undefined,
  math: undefined,
  unsupported: undefined
}

/** Kinds whose content is text the Files panel's editor can show and save. */
export const EDITABLE: ReadonlySet<ContentKind> = new Set(["text", "code", "html", "svg", "markdown", "csv"])
