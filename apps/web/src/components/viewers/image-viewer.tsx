import { t } from "@zorel/i18n"
import { CenterSpinner } from "@zorel/ui"
import { Failed } from "../loaded"
import type { ViewerProps } from "./types"
import { useBlobUrl } from "./use-blob-url"

/** A raster picture, its file name as alt text. */
export function ImageViewer({ source }: ViewerProps) {
  const { state, reload } = useBlobUrl(source)
  if (state.kind === "loading") return <CenterSpinner label={t("common.loading")} />
  if (state.kind === "failed") return <Failed onRetry={reload} />
  return (
    // The box is the whole host area; the picture is fitted inside it (never cropped), with a small corner, not a pill.
    <div className="flex min-h-0 w-full flex-1 items-center justify-center overflow-auto p-4">
      <img src={state.data} alt={source.name} className="max-h-full max-w-full rounded-tag object-contain" />
    </div>
  )
}
