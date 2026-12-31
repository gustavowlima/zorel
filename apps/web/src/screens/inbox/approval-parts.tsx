// The frame of a card in Notifications and in the chat: `look` is the card on its own (chat), flat inside a list (list), or a one-line row (row).
// Title and Meta read the look from the card around them (`in-data-[look=...]`), so a part is written once.
import { Card, cx } from "@zorel/ui"
import type { ComponentProps } from "react"

export type CardLook = "card" | "list" | "row"

const LOOKS: Record<CardLook, string> = {
  card: "gap-3 px-6 py-5",
  // What it asks and its buttons stand on the names' column, as in the chat.
  list: "gap-2.5 rounded-none border-0 bg-transparent px-5 py-4 [&>:not(:first-child)]:ml-11 phone:px-4 [&>pre]:w-auto narrow:[&>:not(:first-child)]:ml-0",
  row: "min-h-(--row-h) flex-row items-center gap-3 narrow:flex-wrap narrow:gap-y-2 rounded-none border-0 bg-transparent px-5 py-3 phone:px-4"
}

export function ApCard({ look = "card", className, ...props }: ComponentProps<typeof Card> & { look?: CardLook }) {
  return <Card {...props} data-look={look} className={cx("flex flex-col", LOOKS[look], className)} />
}

ApCard.Head = function Head({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cx("flex items-center gap-3 in-data-[look=row]:min-w-0 in-data-[look=row]:flex-1 narrow:in-data-[look=row]:basis-full", className)} />
}

ApCard.Who = function Who({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cx("flex min-w-0 flex-1 flex-col in-data-[look=list]:gap-0.5 in-data-[look=row]:gap-0.5", className)} />
}

ApCard.Title = function Title({ className, ...props }: ComponentProps<"span">) {
  return <span {...props} className={cx("truncate font-medium narrow:line-clamp-2 narrow:whitespace-normal", className)} />
}

ApCard.Meta = function Meta({ className, ...props }: ComponentProps<"span">) {
  return <span {...props} className={cx("truncate text-small text-fg-muted", className)} />
}

ApCard.Actions = function Actions({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cx("flex items-center gap-2 [&>[data-variant=ghost]:first-child]:-ml-2.5 narrow:flex-wrap narrow:in-data-[look=row]:pl-11", className)} />
}
