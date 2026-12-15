// An html file as a sandboxed preview (no scripts, no same origin: `sandbox=""` blocks everything), with the source one
// toggle away. A host with an editor has its own switch, so there the preview stands alone.
import { t } from "@zorel/i18n"
import { CenterSpinner, Segmented } from "@zorel/ui"
import { useState } from "react"
import { useResource } from "../../state/resource"
import { Failed } from "../loaded"
import { m } from "./messages"
import { TextViewer } from "./text-viewer"
import { Unsupported } from "./unsupported"
import type { ViewerProps } from "./types"

export function HtmlViewer(props: ViewerProps) {
  const { source, text, editor } = props
  const [showSource, setShowSource] = useState(false)
  const { state, reload } = useResource(async () => (text !== undefined ? text : ((await source.text?.()) ?? null)))
  const shown = text ?? (state.kind === "ready" ? state.data : undefined)
  if (shown === undefined) return state.kind === "failed" ? <Failed onRetry={reload} detail={state.message} /> : <CenterSpinner label={t("common.loading")} />
  if (shown === null) return <Unsupported source={source} reason="cantShow" />
  const preview = <iframe title={m("htmlPreview", { name: source.name })} sandbox="" srcDoc={shown} className="min-h-0 w-full flex-1 border-0" style={{ colorScheme: "light" }} />
  if (editor) return preview
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex-none px-3 pt-2">
        <Segmented
          label={m("view")}
          value={showSource ? "raw" : "view"}
          onChange={(id) => setShowSource(id === "raw")}
          options={[{ id: "view", label: m("preview") }, { id: "raw", label: m("raw") }]}
        />
      </div>
      {showSource ? <TextViewer {...props} /> : preview}
    </div>
  )
}
