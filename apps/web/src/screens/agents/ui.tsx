// Small pieces the agents screens share: text atoms, tags and chips, a status dot, a confirm dialog and the engine's words for a refusal. Local on purpose (extract to @zorel/ui at the second screen that needs one).
import { t } from "@zorel/i18n"
import { Button, Dialog, cx } from "@zorel/ui"
import type { ComponentProps, ReactNode } from "react"
import { engine } from "../../engine"
import "./agents.css"

/** The page's quiet line under a heading or between blocks (an empty list, what a tab is for). */
export function Lead({ className, ...props }: ComponentProps<"p">) {
  return <p {...props} className={cx("m-0 pl-1 text-body-xs text-fg-muted", className)} />
}

/** A small muted text: a hint under a control, a count. `as` picks the element it must be. */
export function Hint({ as: As = "p", className, ...props }: { as?: "p" | "span" | "strong" } & ComponentProps<"p">) {
  return <As {...props} className={cx("m-0 text-small text-fg-muted", className)} />
}

/** What the engine refused, read out as an alert. */
export function ErrorText({ className, ...props }: ComponentProps<"p">) {
  return <p {...props} className={cx("m-0 text-small text-danger", className)} />
}

/** The buttons at the end of a dialog or a card. */
export function Actions({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cx("flex flex-wrap justify-end gap-2", className)} />
}

/** Mono text: a route, an id. No --font-mono token yet, so the stack lives here once. */
export const MONO = "font-[ui-monospace,SF_Mono,Menlo,Consolas,monospace] text-small text-fg-dim"

const DOT = { success: "bg-success", accent: "bg-accent", warning: "bg-warning", danger: "bg-danger" } as const

/** A status dot: available, working, waiting on you, failed. */
export function Dot({ tone = "success", className }: { tone?: keyof typeof DOT; className?: string }) {
  return <span aria-hidden className={cx("size-2 flex-none rounded-full", DOT[tone], className)} />
}

/** The same dot with a line: what an agent does now. Waiting turns the words amber too. */
const NOW_TEXT = { success: "", accent: "", warning: "text-warning", danger: "" } as const
export function Now({ tone = "success", className, children }: { tone?: keyof typeof NOW_TEXT; className?: string; children: ReactNode }) {
  return (
    <span className={cx("flex items-center gap-2 text-body-sm text-fg-secondary", className)}>
      <Dot tone={tone} />
      <span className={cx("truncate", NOW_TEXT[tone])}>{children}</span>
    </span>
  )
}

export function Tag({ as: As = "span", children, hint, className }: { as?: "span" | "li"; children: ReactNode; hint?: string; className?: string }) {
  return <As className={cx("inline-flex h-5.5 items-center rounded-tag bg-hover px-2 text-small-sm whitespace-nowrap text-fg-secondary", className)} title={hint}>{children}</As>
}

/** A row of chips and tags. */
export function Chips({ as: As = "div", className, ...props }: { as?: "div" | "ol" } & ComponentProps<"div">) {
  const Tag = As as "div"
  return <Tag {...props} className={cx("flex flex-wrap items-center gap-2", className)} />
}

/** A chip that ends in a remove button. */
export function Chip({ children }: { children: ReactNode }) {
  return <span className="inline-flex h-(--control-h-sm) items-center gap-1 rounded-full bg-control pr-1 pl-3 text-small font-medium text-fg-secondary">{children}</span>
}

/** A block on a card: the profile's identity and limits. */
export function FormCard({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cx("flex flex-col gap-4 rounded-card border border-border bg-surface px-6 py-4", className)} />
}

/** Two fields side by side, one under the other on a narrow window. */
export function TwoCols({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cx("grid grid-cols-2 gap-4 max-[640px]:grid-cols-1", className)} />
}

/** A destructive or irreversible step, confirmed once. */
export function Confirm({ title, body, action, isOpen, onClose, onConfirm }: { title: string; body: string; action: string; isOpen: boolean; onClose: () => void; onConfirm: () => void }) {
  return (
    <Dialog title={title} isOpen={isOpen} onClose={onClose}>
      <Hint>{body}</Hint>
      <Actions>
        <Button onPress={onClose}>{t("common.cancel")}</Button>
        <Button variant="danger" onPress={() => { onClose(); onConfirm() }}>{action}</Button>
      </Actions>
    </Dialog>
  )
}

/** The engine's own words for a refusal, else the fallback. */
export function refusal(error: unknown, fallback: string): string {
  if (engine.chats.isAdminsOnly(error)) return t("agent.perm.adminsOnly")
  const body = (error as { body?: { message?: unknown } } | undefined)?.body
  return typeof body?.message === "string" && body.message !== "" ? body.message : fallback
}
