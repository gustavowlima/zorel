// The floating note a screen shows after an action ("Task created", an undo): a menu-like card with its action beside it.
// The screen places it (`className`: absolute in a panel, or fixed on the window).
import { t } from "@zorel/i18n"
import { Close, Warning } from "@zorel/icons"
import { Button, IconButton, cx } from "@zorel/ui"
import { useEffect, type ComponentProps } from "react"

export function Toast({ className, ...props }: ComponentProps<"div">) {
  return <div role="status" {...props} className={cx("z-50 flex items-center rounded-menu border border-border-floating bg-float shadow-float", className)} />
}


/** `action`: the one way back, offered while the note is there (an undo). */
export type ActionFeedback = { message: string; tone?: "error"; action?: { label: string; onPress: () => void } }

export function ActionToast({ feedback, onClose }: { feedback: ActionFeedback; onClose: () => void }) {
  const failed = feedback.tone === "error"
  useEffect(() => {
    if (failed) return
    const timeout = setTimeout(onClose, 5000)
    return () => clearTimeout(timeout)
  }, [failed, feedback, onClose])
  return (
    <Toast role={failed ? "alert" : "status"} className="fixed inset-x-0 bottom-[calc(1.5rem+var(--safe-b))] mx-auto w-max max-w-[calc(100%-2rem)] gap-2 py-2 pe-2 ps-4 text-small">
      {failed && <Warning size={16} aria-hidden className="shrink-0 text-danger" />}
      <span>{feedback.message}</span>
      {feedback.action && <Button size="xs" variant="ghost" onPress={() => { feedback.action?.onPress(); onClose() }}>{feedback.action.label}</Button>}
      <IconButton icon={Close} label={t("common.close")} size="xs" onPress={onClose} />
    </Toast>
  )
}
