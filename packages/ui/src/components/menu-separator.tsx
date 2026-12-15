import { cx } from "../cx.ts"

export function MenuSeparator({ className }: { className?: string }) {
  return <li role="separator" className={cx("zr-context-sep my-1 h-px bg-border", className)} />
}
