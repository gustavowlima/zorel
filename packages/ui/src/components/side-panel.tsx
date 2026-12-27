import type { ComponentProps } from "react"
import { cx } from "../cx"

/** The shell of every panel beside a screen (on a phone, over the whole of it): the left hairline and one motion. It slides in; inside <Presence> it slides out too (`.zr-drawer`). */
export function SidePanel({ className, ...props }: ComponentProps<"aside">) {
  return <aside {...props} className={cx("zr-drawer relative flex h-full min-h-0 flex-none animate-drawer-in flex-col border-l border-border bg-surface motion-reduce:animate-none phone:fixed phone:inset-0 phone:z-40 phone:h-auto phone:w-full! phone:max-w-none phone:min-w-0 phone:border-l-0 phone:pad-safe", className)} />
}
