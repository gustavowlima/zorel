// Settings on the agent page: SettingList (a card, a hairline between its rows) of Setting rows, each with Setting.Text
// (Setting.Title over Setting.Hint) on the left and its control after it. Notice is a titled line inside such a card.
import { cx } from "@zorel/ui"
import type { ComponentProps } from "react"

export function SettingList({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cx("flex flex-col divide-y divide-border rounded-card border border-border bg-surface px-5 phone:px-4", className)} />
}

/** `stack`: the control sits under the text. */
export function Setting({ stack, className, ...props }: ComponentProps<"div"> & { stack?: boolean }) {
  return <div {...props} className={cx("flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-4", stack && "flex-col items-start justify-start gap-2", className)} />
}

function Text({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cx("flex min-w-0 grow basis-70 flex-col gap-0.5", className)} />
}

function Title({ className, ...props }: ComponentProps<"span">) {
  return <span {...props} className={cx("font-medium", className)} />
}

function Hint({ className, ...props }: ComponentProps<"span">) {
  return <span {...props} className={cx("text-small text-fg-muted", className)} />
}

Setting.Text = Text
Setting.Title = Title
Setting.Hint = Hint

/** A bold line with a quieter one under it (and an action), inside a card. */
export function Notice({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 py-3">
      <strong className="font-medium">{title}</strong>
      <span className="text-small text-fg-muted">{children}</span>
      {action && <div>{action}</div>}
    </div>
  )
}
