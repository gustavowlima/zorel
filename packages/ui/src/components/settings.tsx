import { ChevronRight } from "@zorel/icons"
import type { ReactNode } from "react"
import { Button } from "./button"
import { Dialog, DialogActions, DialogBody } from "./dialog"
import { cva } from "class-variance-authority"
import { cx } from "../cx"
import { groupTitleStyles } from "./looks"

/** The head of a group: its title, an action at the end of the line, a hint under them. */
export function SettingsHeader({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <header className="zr-set-head">
      <div className="zr-set-title flex min-h-(--leading-small) items-center justify-between gap-3 [&>button]:flex-none [&>button]:whitespace-nowrap">
        <h2 className={groupTitleStyles}>{title}</h2>
        {action}
      </div>
      {hint && <p className="mt-1 mb-0 max-w-[64ch] text-small leading-small text-fg-muted">{hint}</p>}
    </header>
  )
}

const cardStyles = cva("zr-set-card rounded-block border border-border bg-surface px-5 phone:px-4", {
  variants: {
    columns: {
      1: "flex flex-col [&>*+*]:border-t [&>*+*]:border-border",
      // Two columns of rows: a hairline between the lines (not between the two in one line); one column when narrow.
      2: "grid grid-cols-2 gap-x-8 max-[760px]:grid-cols-1 [&>*:nth-child(n+3)]:border-t [&>*:nth-child(n+3)]:border-border max-[760px]:[&>*:nth-child(2)]:border-t max-[760px]:[&>*:nth-child(2)]:border-border"
    }
  },
  defaultVariants: { columns: 1 }
})

/** The opaque card the rows of a group sit on. `columns` 2 lays the rows out in two columns. */
export function SettingsCard({ children, className, columns }: { children: ReactNode; className?: string; columns?: 1 | 2 }) {
  return <div className={cx(cardStyles({ columns: columns ?? 1 }), className)}>{children}</div>
}

/** A titled group of setting rows on one opaque card, a hairline between rows (DESIGN: SettingRow). It is a header and a card;
 * compose those two directly for a group that needs another layout inside. */
export function SettingsGroup({ title, hint, action, children, id, className }: { title?: string; hint?: string; action?: ReactNode; children: ReactNode; id?: string; className?: string }) {
  return (
    <section className={cx("zr-set-group flex flex-col gap-3", className)} data-anchor={id ?? title}>
      {title && <SettingsHeader title={title} {...(hint !== undefined && { hint })} {...(action !== undefined && { action })} />}
      <SettingsCard>{children}</SettingsCard>
    </section>
  )
}

const hintStyles = cva("zr-set-hint max-w-[64ch] [overflow-wrap:anywhere] text-small leading-small", { variants: { tone: { default: "text-fg-muted", warning: "zr-set-warn text-warning" } }, defaultVariants: { tone: "default" } })

// The wash is its own layer, as wide as the card (its side padding) and round where the card is, so the hairlines and the text stay where they are.
const LINK_ROW = cx(
  "group relative isolate flex min-h-(--row-h) w-full cursor-default items-center gap-3 border-0 bg-transparent py-3 text-left [font:inherit]",
  "before:absolute before:-inset-x-5 phone:before:-inset-x-4 before:inset-y-0 before:-z-1 before:bg-hover before:opacity-0 before:transition-opacity before:duration-(--dur-fast) hover:before:opacity-100 active:before:opacity-100 motion-reduce:before:transition-none",
  "first:before:rounded-t-[calc(var(--radius-block)-1px)] last:before:rounded-b-[calc(var(--radius-block)-1px)]"
)

/** One setting: its title and hint on the left, its control on the right; `actions` sit on a quiet line under the hint. */
export function SettingRow({ title, hint, control, actions, lead, tone, anchor, className }: { title: ReactNode; hint?: ReactNode; control?: ReactNode; actions?: ReactNode; lead?: ReactNode; tone?: "warning"; anchor?: string; className?: string }) {
  return (
    <div className={cx("zr-set-row flex min-h-(--row-h) flex-wrap items-center gap-x-6 gap-y-2 py-4 phone:gap-x-4 phone:has-[>.zr-set-control>.zr-switch:only-child]:flex-nowrap", className)} data-anchor={anchor ?? (typeof title === "string" ? title : undefined)}>
      <div className="zr-set-text flex min-w-0 shrink grow basis-70 items-center gap-3 phone:basis-40 phone:has-[>.zr-set-lead]:basis-36">
        {lead && <span className="zr-set-lead inline-flex flex-none text-fg-muted">{lead}</span>}
        <div className="zr-set-body flex min-w-0 flex-1 flex-col gap-1">
          <div className="zr-set-name text-body leading-body font-medium [overflow-wrap:anywhere]">{title}</div>
          {hint ? <div className={hintStyles({ tone: tone ?? "default" })}>{hint}</div> : null}
          {actions && <div className="zr-set-actions flex flex-wrap items-center gap-x-4 gap-y-1 pt-1">{actions}</div>}
        </div>
      </div>
      {control && <div className="zr-set-control ml-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-2 [&>.zr-select]:min-w-0 [&>.zr-select]:max-w-full [&_.zr-select-value]:whitespace-normal [&_.zr-select-value]:text-left [&_.zr-select-value]:leading-5 [&_.zr-select-trigger]:h-auto [&_.zr-select-trigger]:min-h-(--control-h-sm) [&_.zr-select-trigger]:py-1 [&_.zr-select-trigger[data-variant=field]]:min-w-34 [&_.zr-select-trigger[data-variant=field]]:border-transparent [&_.zr-select-trigger[data-variant=field]]:bg-control [&_.zr-select-trigger[data-variant=field]]:text-body [&_.zr-select-trigger[data-variant=field][data-hovered]]:bg-bg-control-hover [&_.zr-select-trigger[data-variant=field][aria-expanded=true]]:bg-bg-control-hover">{control}</div>}
    </div>
  )
}

/** A row that opens something: the whole of it is the button, and its hover fills the card from edge to edge. `end`: what sits before the chevron. */
export function SettingLink({ title, hint, lead, end, tone, onPress, ...props }: { title: ReactNode; hint?: ReactNode; lead?: ReactNode; end?: ReactNode; tone?: "warning"; onPress: () => void; "data-testid"?: string }) {
  return (
    <button {...props} type="button" onClick={onPress} className={LINK_ROW}>
      {lead && <span className="inline-flex flex-none text-fg-muted">{lead}</span>}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-body leading-body font-medium text-fg">{title}</span>
        {hint && <span className={cx(hintStyles({ tone: tone ?? "default" }), "max-w-none truncate")}>{hint}</span>}
      </span>
      {end}
      <ChevronRight size={16} aria-hidden className="flex-none text-fg-dim transition-colors duration-(--dur-fast) group-hover:text-fg" />
    </button>
  )
}

/** A section with nothing in it yet, on a card of its own. The drawn EmptyState is for a page that is empty as a whole. */
export function EmptyRow({ title, hint, action, className }: { title: string; hint?: string; action?: ReactNode; className?: string }) {
  return <SettingsCard {...(className && { className })}><SettingRow title={<span className="font-normal text-fg-muted">{title}</span>} hint={hint} control={action} /></SettingsCard>
}

/** A titled block of a page (a title with an action at its end, a note under them) over whatever the caller lays out. */
export function Section({ title, note, action, children, className }: { title: string; note?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx("zr-section flex flex-col gap-3", className)}>
      <div className="zr-section-head grid min-h-(--leading-lead) grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5">
        <h2 className={cx("zr-section-title", groupTitleStyles)}>{title}</h2>
        {action && <div className="zr-section-action col-start-2 row-start-1">{action}</div>}
        {note ? <p className="zr-section-note col-span-full m-0 text-small leading-small text-fg-muted">{note}</p> : null}
      </div>
      {children}
    </section>
  )
}

const noteStyles = cva("zr-note m-0 py-3 text-body", { variants: { tone: { none: "text-fg-muted", danger: "zr-note-danger text-danger", warning: "zr-note-warning text-warning" } }, defaultVariants: { tone: "none" } })

/** A line of text inside a card or under a control: an empty list, a refusal. */
export function Note({ children, tone, className }: { children: ReactNode; tone?: "danger" | "warning"; className?: string }) {
  return (
    <p className={cx(noteStyles({ tone: tone ?? "none" }), className)} role={tone === "danger" ? "alert" : undefined}>
      {children}
    </p>
  )
}

/** Asks before a change that cannot be taken back: Cancel first, the destructive action second. */
export function ConfirmDialog({ title, body, action, cancel, isOpen, onCancel, onConfirm }: { title: string; body: string; action: string; /** The word for Cancel: this package has no catalog. */ cancel: string; isOpen: boolean; onCancel: () => void; onConfirm: () => void }) {
  return (
    <Dialog title={title} isOpen={isOpen} onClose={onCancel} size="sm">
      <DialogBody>{body}</DialogBody>
      <DialogActions>
        <Button onPress={onCancel}>{cancel}</Button>
        <Button variant="danger" autoFocus onPress={onConfirm}>{action}</Button>
      </DialogActions>
    </Dialog>
  )
}
