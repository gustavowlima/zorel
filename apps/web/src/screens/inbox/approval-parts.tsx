// A one-line row in Notifications that is not a request: what it is, a line under it and its buttons.
import { Card, cx } from "@zorel/ui"
import type { ComponentProps } from "react"

export function ApCard({ className, ...props }: ComponentProps<typeof Card>) {
  return <Card {...props} className={cx("flex min-h-(--row-h) flex-row items-center gap-3 rounded-none border-0 bg-transparent px-5 py-3 narrow:flex-wrap narrow:gap-y-2 phone:px-4", className)} />
}

ApCard.Head = function Head({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cx("flex min-w-0 flex-1 items-center gap-3 narrow:basis-full", className)} />
}

ApCard.Who = function Who({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cx("flex min-w-0 flex-1 flex-col gap-0.5", className)} />
}

ApCard.Title = function Title({ className, ...props }: ComponentProps<"span">) {
  return <span {...props} className={cx("truncate font-medium narrow:line-clamp-2 narrow:whitespace-normal", className)} />
}

ApCard.Meta = function Meta({ className, ...props }: ComponentProps<"span">) {
  return <span {...props} className={cx("truncate text-small text-fg-muted", className)} />
}

ApCard.Actions = function Actions({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cx("flex items-center gap-2 narrow:flex-wrap narrow:pl-11", className)} />
}
