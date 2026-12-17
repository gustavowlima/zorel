// A PDF in the browser's own reader; where there is none, the download is the way out.
import { t } from "@zorel/i18n"
import { Button, CenterSpinner } from "@zorel/ui"
import { Failed } from "../loaded"
import { downloadSource } from "./download-source"
import { m } from "./messages"
import type { ViewerProps } from "./types"
import { useBlobUrl } from "./use-blob-url"

export function PdfViewer({ source }: ViewerProps) {
  const { state, reload } = useBlobUrl(source)
  if (state.kind === "loading") return <CenterSpinner label={t("common.loading")} />
  if (state.kind === "failed") return <Failed onRetry={reload} detail={state.message} />
  return (
    <object data={state.data} type="application/pdf" aria-label={source.name} className="min-h-0 w-full flex-1">
      <div className="flex flex-col items-center gap-3 p-6 text-center text-small text-fg-muted">
        <p className="m-0">{m("pdfFallback")}</p>
        <div className="flex gap-2">
          {source.openInApp && <Button variant="secondary" size="sm" onPress={source.openInApp}>{m("openInApp")}</Button>}
          <Button variant="secondary" size="sm" onPress={() => void downloadSource(source)}>{m("download")}</Button>
        </div>
      </div>
    </object>
  )
}
