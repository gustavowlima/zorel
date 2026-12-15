// Markdown rendered, with the source one toggle away (the host's editor when it has one).
import { Markdown } from "../../screens/chat/markdown"
import { t } from "@zorel/i18n"
import { CenterSpinner } from "@zorel/ui"
import { Failed } from "../loaded"
import { useResource } from "../../state/resource"
import { m } from "./messages"
import { Unsupported } from "./unsupported"
import type { ViewerProps } from "./types"

export function MarkdownViewer({ source, text }: ViewerProps) {
  const { state, reload } = useResource(async () => (text !== undefined ? text : ((await source.text?.()) ?? null)))
  const shown = text ?? (state.kind === "ready" ? state.data : undefined)
  if (shown === undefined) return state.kind === "failed" ? <Failed onRetry={reload} /> : <CenterSpinner label={t("common.loading")} />
  if (shown === null) return <Unsupported source={source} title={m("cantShow")} />
  return (
    <div className="min-h-0 flex-1 overflow-auto p-4" tabIndex={0} role="region" aria-label={source.name}>
      <Markdown text={shown} />
    </div>
  )
}
