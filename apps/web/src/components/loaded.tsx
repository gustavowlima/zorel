// How every screen draws a `useResource` that is not ready: loading, failed (with Try again), or the data.
import { t } from "@zorel/i18n"
import { isStatusLine } from "@zorel/client"
import { Button, EmptyState, Skeleton } from "@zorel/ui"
import type { ReactNode } from "react"
import type { Resource } from "../state/resource"

/** A spinner, with an optional line beside it. */
export function Loading({ label = t("common.loading"), children }: { label?: string; children?: ReactNode }) {
  return (
    <div className="zr-loading">
      <Skeleton rows={3} label={label} />
      {children}
    </div>
  )
}

/** The read failed: the offline scene, what happened (`text`), a quiet `detail`
 * (the engine's reason; a bare HTTP status line is left out), and a way to ask again. */
export function Failed({ onRetry, text = t("common.loadFailed"), detail }: { onRetry?: () => void; text?: string; detail?: string }) {
  const reason = detail && !isStatusLine(detail) ? detail : undefined
  return (
    <div className="zr-load-failed" role="alert">
      <EmptyState
        scene="offline"
        title={text}
        {...(reason ? { hint: reason } : {})}
        action={onRetry ? <Button variant="secondary" size="sm" onPress={onRetry}>{t("common.retry")}</Button> : undefined}
      />
    </div>
  )
}

/** Loading, failed (with Try again, the engine's own words as detail) or ready, for a `useResource`. */
export function Loaded<T>({ resource, reload, children, failedText, failedDetail, loading }: { resource: Resource<T>; reload: () => void; children: (data: T) => ReactNode; failedText?: string; failedDetail?: string; loading?: ReactNode }) {
  if (resource.kind === "loading") return <Loading>{loading}</Loading>
  if (resource.kind === "failed") return <Failed onRetry={reload} text={failedText} detail={failedDetail ?? resource.message} />
  return <>{children(resource.data)}</>
}
