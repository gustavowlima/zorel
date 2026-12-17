// The small parts the field panel, the select editor and the option editor are made of. Tokens only.
import type { ComponentProps, ReactNode } from "react"
import { cx } from "@zorel/ui"

/** The card's content column (the panel itself is sized by FloatingPanel's className, see PANEL). */
export const PANEL = "box-border flex w-68 flex-col gap-1.5"

export const PanelBody = ({ className, ...props }: ComponentProps<"div">) => <div {...props} className={cx("flex min-w-0 flex-col gap-1.5", className)} />

export const PanelHead = ({ children }: { children: ReactNode }) => <div className="flex items-center gap-1.5">{children}</div>

export const PanelTitle = ({ children }: { children: ReactNode }) => <span className="min-w-0 truncate text-small font-semibold text-fg-secondary">{children}</span>

export const PanelLabel = ({ children }: { children: ReactNode }) => <span className="px-1 text-label text-fg-muted">{children}</span>

export const PanelNote = ({ children }: { children: ReactNode }) => <p className="m-0 p-2 text-small text-fg-muted">{children}</p>

export const PanelError = ({ children }: { children: ReactNode }) => <p role="alert" className="m-0 px-1 text-label text-danger">{children}</p>

export const PanelActions = ({ children }: { children: ReactNode }) => <div className="flex justify-end gap-2">{children}</div>

/** A one-line text field; `aria-invalid` shows the danger ring. */
export function PickSearch({ className, ...props }: ComponentProps<"input">) {
  return (
    <input
      {...props}
      className={cx(
        "box-border h-(--control-h-sm) w-full min-w-0 rounded-item bg-field px-2.5 text-small text-fg outline-none focus:shadow-[inset_0_0_0_1px_var(--color-border-field-focus)] aria-invalid:shadow-[inset_0_0_0_1px_var(--color-danger)]",
        className
      )}
    />
  )
}

/** A row of a pick list (an option with its pencil): the pencil shows on hover, on the active row and on focus. */
export const PICK_ROW = "group/pick flex min-h-(--menu-row-h) items-center gap-1 rounded-inset pr-1 pl-2 hover:bg-control data-[active]:bg-control"
export const PICK_MAIN = "flex h-(--menu-row-h) min-w-0 flex-1 cursor-default items-center gap-2 bg-transparent p-0 text-left text-small text-fg outline-none"
export const PICK_EDIT = "inline-flex size-(--control-h-xs) cursor-default items-center justify-center rounded-control-sm bg-transparent p-0 text-fg-muted opacity-0 transition-[opacity] duration-(--dur-fast) ease-out group-hover/pick:opacity-100 group-data-[active]/pick:opacity-100 hover:bg-control-hover hover:text-fg focus-visible:opacity-100 motion-reduce:transition-none"
