// The few pieces every section of part B shares. The rows, groups, notes and confirm dialogs are @zorel/ui's (part A uses the
// same); what is here is only what they leave out: a back button, a status mark, a confirm hook, a failure's words. The look of the
// rest is utilities (tokens only).
import { t } from "@zorel/i18n"
import { Button, ConfirmDialog, cx } from "@zorel/ui"
import { ChevronLeft } from "@zorel/icons"
import { type ComponentProps, type ReactNode, useCallback, useState } from "react"

export function BackButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Button className="-ml-2 self-start" variant="ghost" size="sm" onPress={onPress}>
      <ChevronLeft size={16} aria-hidden />
      {label}
    </Button>
  )
}

/** A status: its icon, then its word (never colour alone). */
const STATUS_TONE = { ok: "text-success", warn: "text-warning", wait: "text-fg-muted" } as const

export function Status({ tone, icon, children }: { tone: "ok" | "warn" | "wait"; icon: ReactNode; children: ReactNode }) {
  return (
    <span className={cx("inline-flex items-center gap-1.5 text-label", STATUS_TONE[tone])}>
      {icon}
      {children}
    </span>
  )
}

/** A section's column: its groups, 18px apart. */
export function Column({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cx("flex flex-col gap-4.5", className)} />
}

/** A line under a title: small and quiet. */
export function Muted({ className, ...props }: ComponentProps<"span">) {
  return <span {...props} className={cx("text-small text-fg-muted", className)} />
}

/** The small quiet heading above a group of rows. */
export const GROUP_TITLE = "m-0 text-body-xs leading-small font-normal text-fg-muted"

/** A titled group: a quiet heading (with something at its end) over whatever the caller lays out. */
export function Group({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <div className="flex min-h-(--control-h-sm) items-center justify-between gap-3">
        <h2 className={GROUP_TITLE}>{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  )
}

/** A small round mark: a legend's colour, the live dot. */
export function Dot({ color }: { color: string }) {
  return <span className="size-2 flex-none rounded-full" style={{ background: color }} aria-hidden />
}

/** A paragraph that introduces a section. */
export function Lede({ className, ...props }: ComponentProps<"p">) {
  return <p {...props} className={cx("m-0 text-body-xs text-fg-muted", className)} />
}

/** The words of a refusal or failure next to the control that caused it. */
export function ErrorLine({ className, ...props }: ComponentProps<"span">) {
  return <span role="alert" {...props} className={cx("text-danger", className)} />
}

/** Buttons side by side, wrapping on a narrow panel. */
export function Actions({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cx("flex flex-wrap items-center gap-2", className)} />
}

/** A label over its field. */
export function FieldBlock({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cx("flex flex-col gap-1", className)} />
}

/** A pill-shaped tag: a command, a source, a class. */
export const BADGE = "inline-flex h-5 flex-none items-center rounded-full bg-hover px-2 text-label font-medium text-fg-muted inset-ring-1 inset-ring-border data-[danger]:text-danger"
export function Badge({ className, ...props }: ComponentProps<"span">) {
  return <span {...props} className={cx(BADGE, className)} />
}

/** A bordered panel for a block of content (a skill's text, the stats). */
export function Panel({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cx("rounded-card border border-border bg-surface p-4", className)} />
}

/** A button that reads as a link in running text. */
export function LinkButton({ className, ...props }: ComponentProps<"button">) {
  return <button type="button" {...props} className={cx("cursor-default border-0 bg-transparent p-0 text-accent-text [font:inherit] hover:underline", className)} />
}

/** A row's title and hint, stacked and filling the row (for a row you lay out yourself). */
export function RowText({ className, ...props }: ComponentProps<"span">) {
  return <span {...props} className={cx("flex min-w-0 flex-1 flex-col", className)} />
}
export function RowTitle({ className, ...props }: ComponentProps<"span">) {
  return <span {...props} className={cx("text-body leading-body font-medium wrap-anywhere", className)} />
}
export function RowHint({ className, ...props }: ComponentProps<"span">) {
  return <span {...props} className={cx("max-w-[64ch] text-small leading-small text-fg-muted wrap-anywhere", className)} />
}

interface ConfirmSpec {
  title: string
  body: string
  action: string
  onConfirm: () => void
}

/** `const [ask, dialog] = useConfirm()`: `ask(spec)` opens the dialog; render `dialog` once in the section. */
export function useConfirm(): [(spec: ConfirmSpec) => void, ReactNode] {
  const [spec, setSpec] = useState<ConfirmSpec | null>(null)
  const ask = useCallback((next: ConfirmSpec) => setSpec(next), [])
  const close = () => setSpec(null)
  return [
    ask,
    spec && (
      <ConfirmDialog
        title={spec.title}
        body={spec.body}
        action={spec.action}
        cancel={t("common.cancel")}
        isOpen
        onCancel={close}
        onConfirm={() => {
          close()
          spec.onConfirm()
        }}
      />
    )
  ]
}

/** The words of an engine failure for a line under the list. */
export const failureText = (error: unknown): string => (error instanceof Error && error.message ? error.message : String(error))
