// How every screen draws a `useResource` that is not ready: loading, failed (with Try again), or the data.
import { t } from "@zorel/i18n"
import { isStatusLine } from "@zorel/client"
import { Button, EmptyState, Spinner, cx } from "@zorel/ui"
import { type ReactNode, useEffect, useState } from "react"
import { isUnavailable, type Resource } from "../state/resource"

/** Fast loads keep the layout quiet. Show a short status only when the wait is noticeable. */
export function Loading({ label = t("common.loading"), children, compact = false }: { label?: string; children?: ReactNode; compact?: boolean }) {
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const delay = setTimeout(() => setVisible(true), 180)
    return () => clearTimeout(delay)
  }, [])
  return (
    <div className={cx("flex flex-col items-center justify-center gap-2 text-small text-fg-muted", compact ? "min-h-12" : "min-h-36 p-6")} aria-busy="true">
      {visible && <div className="flex items-center gap-2"><Spinner label={label} /><span aria-hidden>{label}</span></div>}
      {children}
    </div>
  )
}

/** The engine's reason worth showing under a failure (not a bare HTTP status line or a transport's own words). */
export const reasonOf = (detail: string | undefined) => (detail && !isStatusLine(detail) && !isUnavailable(detail) ? detail : undefined)

/** The read failed: the offline scene, what happened (`text`), a quiet `detail`
 * (the engine's reason; a bare HTTP status line or a transport's own words are left out), and a way to ask again. */
export function Failed({ onRetry, text = t("common.loadFailed"), detail }: { onRetry?: () => void; text?: string; detail?: string }) {
  const reason = reasonOf(detail)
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

/** Loading, failed (with Try again, the engine's own words as detail) or ready, for a `useResource`. A `skeleton` (the shape of
 * what is coming) stands in for the plain loading status. */
export function Loaded<T>({ resource, reload, children, failedText, failedDetail, loading, skeleton }: { resource: Resource<T>; reload: () => void; children: (data: T) => ReactNode; failedText?: string; failedDetail?: string; loading?: ReactNode; skeleton?: ReactNode }) {
  if (resource.kind === "loading") return skeleton ?? <Loading>{loading}</Loading>
  if (resource.kind === "failed") return <Failed onRetry={reload} text={failedText} detail={failedDetail ?? resource.message} />
  return <>{children(resource.data)}</>
}
