// Shows a file by what it is: the content-kind table says the kind, the viewer table says the viewer. Used by the chat's
// Files panel, the attachment dialog and (later) the artifact shell for the kinds it does not edit.
import { kindOfFile } from "@zorel/client"
import { lazy, Suspense, useMemo, useState } from "react"
import { t } from "@zorel/i18n"
import { CenterSpinner, Segmented } from "@zorel/ui"
import { m } from "./messages"
import { Unsupported } from "./unsupported"
import { VIEWERS, type ViewerEntry } from "./viewer-registry"
import { ViewerBoundary } from "./viewer-boundary"
import type { ViewerProps } from "./types"

type Props = ViewerProps & { size?: number | undefined }

function Body({ entry, ...props }: ViewerProps & { entry: ViewerEntry }) {
  const [attempt, setAttempt] = useState(0)
  // A new lazy per attempt: React keeps a failed lazy as failed for good.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` is not read inside; it only forces a new lazy after a failed load.
  const View = useMemo(() => ("view" in entry ? entry.view : lazy(entry.load)), [entry, attempt])
  return (
    <ViewerBoundary key={attempt} onRetry={() => setAttempt(attempt + 1)}>
      <Suspense fallback={<CenterSpinner label={t("common.loading")} />}>
        <View {...props} />
      </Suspense>
    </ViewerBoundary>
  )
}

export function ContentView({ size, ...props }: Props) {
  const { source, editor } = props
  const { kind, tooLarge } = kindOfFile(source.name, undefined, size)
  const entry = VIEWERS[kind]
  const [raw, setRaw] = useState(false)
  if (tooLarge) return <Unsupported source={source} title={m("tooLarge")} />
  if (!entry) return <Unsupported source={source} title={m("cantShow")} />
  // A host with an editor and a view that is not the editor: the person picks, the view first.
  if (entry.toggle && editor) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex-none px-3 pt-2">
          <Segmented
            label={m("view")}
            value={raw ? "raw" : "view"}
            onChange={(id) => setRaw(id === "raw")}
            options={[{ id: "view", label: m(entry.toggle) }, { id: "raw", label: m("raw") }]}
          />
        </div>
        {raw ? editor : <Body key={source.key} entry={entry} {...props} />}
      </div>
    )
  }
  return <Body key={source.key} entry={entry} {...props} />
}
