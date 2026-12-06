// Text and code: the host's own editor when it has one (the Files panel), else the text read-only, focusable so the
// keyboard can scroll it.
import { Failed, Loading } from "../loaded"
import { useResource } from "../../state/resource"
import { m } from "./messages"
import { Unsupported } from "./unsupported"
import type { ViewerProps } from "./types"

export function TextViewer({ source, text, editor }: ViewerProps) {
  const { state, reload } = useResource(async () => (text !== undefined || editor ? "" : ((await source.text?.()) ?? null)))
  if (editor) return <>{editor}</>
  const shown = text ?? (state.kind === "ready" ? state.data : undefined)
  if (shown === undefined) return state.kind === "failed" ? <Failed onRetry={reload} /> : <Loading />
  if (shown === null) return <Unsupported source={source} title={m("cantShow")} />
  return (
    <pre className="vw-text" tabIndex={0} role="region" aria-label={source.name}>
      {shown}
    </pre>
  )
}
