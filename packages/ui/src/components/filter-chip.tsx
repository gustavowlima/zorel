import type { ZIcon } from "@zorel/icons"
import { cx } from "../cx.ts"

/** A type filter with its count; `selected` is exposed as `aria-pressed`. `icon` with `kindId` marks a kind in its identity colour. */
export function FilterChip({ label, count, selected, icon: Icon, kindId, onPress, className }: { className?: string; label: string; count?: number; selected?: boolean; icon?: ZIcon; kindId?: string | undefined; onPress: () => void }) {
  return (
    <button type="button" className={cx("zr-chip inline-flex h-(--control-h-sm) cursor-default items-center gap-1.5 rounded-control-sm border border-border bg-transparent px-3 text-small text-fg-secondary outline-none [font-family:inherit] hover:bg-hover aria-pressed:border-accent-line aria-pressed:bg-accent-soft aria-pressed:text-accent-text", className)} aria-pressed={selected ?? false} data-kind={kindId} onClick={onPress}>
      {Icon && <span className={cx("zr-chip-icon inline-flex flex-none", kindId && !selected && "text-(color:--kind)")} aria-hidden><Icon size={16} strokeWidth={1.6} /></span>}
      <span>{label}</span>
      {count !== undefined && <span className="zr-chip-count text-label text-fg-dim">{count}</span>}
    </button>
  )
}
