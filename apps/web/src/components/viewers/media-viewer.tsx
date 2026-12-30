// Audio and video with the webview's own controls. The bytes are fetched whole (the cap is 200 MB); the server also
// answers Range for a client that streams.
import { t } from "@zorel/i18n"
import { CenterSpinner } from "@zorel/ui"
import { Failed } from "../loaded"
import type { ViewerProps } from "./types"
import { useBlobUrl } from "./use-blob-url"

export function MediaViewer({ source }: ViewerProps) {
  const { state, reload } = useBlobUrl(source)
  if (state.kind === "loading") return <CenterSpinner label={t("common.loading")} />
  if (state.kind === "failed") return <Failed onRetry={reload} detail={state.message} />
  return (
    <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-canvas p-4">
      {source.mime.startsWith("video/") ? (
        // biome-ignore lint/a11y/useMediaCaption: the user's own files carry no caption track to point at.
        <video src={state.data} controls aria-label={source.name} className="max-h-full max-w-full" />
      ) : (
        // biome-ignore lint/a11y/useMediaCaption: the user's own files carry no caption track to point at.
        <audio src={state.data} controls aria-label={source.name} className="w-[min(100%,--spacing(120))]" />
      )}
    </div>
  )
}
