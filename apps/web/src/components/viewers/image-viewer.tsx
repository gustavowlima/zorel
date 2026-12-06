import { Failed, Loading } from "../loaded"
import type { ViewerProps } from "./types"
import { useBlobUrl } from "./use-blob-url"

/** A raster picture, its file name as alt text. */
export function ImageViewer({ source }: ViewerProps) {
  const { state, reload } = useBlobUrl(source)
  if (state.kind === "loading") return <Loading />
  if (state.kind === "failed") return <Failed onRetry={reload} />
  return (
    <div className="vw-image">
      <img src={state.data} alt={source.name} />
    </div>
  )
}
