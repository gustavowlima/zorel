// Audio and video with the webview's own controls. The bytes are fetched whole (the cap is 200 MB); the server also
// answers Range for a client that streams.
import { Failed, Loading } from "../loaded"
import type { ViewerProps } from "./types"
import { useBlobUrl } from "./use-blob-url"

export function MediaViewer({ source }: ViewerProps) {
  const { state, reload } = useBlobUrl(source)
  if (state.kind === "loading") return <Loading />
  if (state.kind === "failed") return <Failed onRetry={reload} />
  return (
    <div className="vw-media">
      {source.mime.startsWith("video/") ? <video src={state.data} controls aria-label={source.name} /> : <audio src={state.data} controls aria-label={source.name} />}
    </div>
  )
}
