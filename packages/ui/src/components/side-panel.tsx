import type { ComponentProps } from "react"
import { cx } from "../cx.ts"

/** The shell of every panel beside a screen: the left hairline and one motion. It slides in; inside <Presence> it slides out too (`.zr-drawer`). */
export function SidePanel({ className, ...props }: ComponentProps<"aside">) {
  return <aside {...props} className={cx("zr-drawer relative flex h-full min-h-0 flex-none animate-drawer-in flex-col border-l border-border bg-surface motion-reduce:animate-none", className)} />
}
