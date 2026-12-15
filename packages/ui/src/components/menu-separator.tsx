import { cx } from "../cx.ts"

export function MenuSeparator({ className }: { className?: string }) {
  return (
    // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: a separator inside a menu's list must stay an li; an hr is not a valid child of ul
    // biome-ignore lint/a11y/useSemanticElements: an hr is not a valid child of ul
    <li role="separator" className={cx("zr-context-sep mx-2 my-1.5 h-0 shrink-0 border-0 border-t border-solid border-border-strong", className)} />
  )
}
