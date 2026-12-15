// Text and code: the host's own editor when it has one (the Files panel), else the text read-only, focusable so the
// keyboard can scroll it.
import { t } from "@zorel/i18n"
import { CenterSpinner } from "@zorel/ui"
import { Failed } from "../loaded"
import { useResource } from "../../state/resource"
import { m } from "./messages"
import { Unsupported } from "./unsupported"
import type { ViewerProps } from "./types"

export function TextViewer({ source, text, editor }: ViewerProps) {
  const { state, reload } = useResource(async () => (text !== undefined || editor ? "" : ((await source.text?.()) ?? null)))
  if (editor) return <>{editor}</>
  const shown = text ?? (state.kind === "ready" ? state.data : undefined)
  if (shown === undefined) return state.kind === "failed" ? <Failed onRetry={reload} /> : <CenterSpinner label={t("common.loading")} />
  if (shown === null) return <Unsupported source={source} title={m("cantShow")} />
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must take focus so the keyboard can scroll it (WCAG 2.1.1).
    // biome-ignore lint/a11y/useSemanticElements: a `pre` keeps the whitespace of the text; a `section` would not.
    <pre className="m-0 min-h-0 flex-1 overflow-auto bg-code p-3 font-[ui-monospace,'SF_Mono',Menlo,Consolas,monospace] text-small leading-[1.5] whitespace-pre text-fg" tabIndex={0} role="region" aria-label={source.name}>
      {shown}
    </pre>
  )
}
