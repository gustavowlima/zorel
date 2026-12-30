import type { ZIcon } from "@zorel/icons"
import { cx } from "../cx"

/** A type filter with its count; `selected` is exposed as `aria-pressed`. `icon` with `kindId` marks a kind in its identity colour. */
export function FilterChip({ label, count, selected, icon: Icon, kindId, onPress, className }: { className?: string; label: string; count?: number; selected?: boolean; icon?: ZIcon; kindId?: string | undefined; onPress: () => void }) {
  return (
    <button type="button" className={cx("zr-chip inline-flex h-(--control-h) cursor-default items-center gap-2 rounded-control border-0 bg-transparent px-3 text-body-sm font-medium text-fg-muted outline-none transition-[background-color,color,box-shadow] duration-(--dur-fast) [font-family:inherit] hover:bg-hover hover:text-fg active:bg-control aria-pressed:bg-control aria-pressed:text-fg aria-pressed:inset-ring-1 aria-pressed:inset-ring-border motion-reduce:transition-none", className)} aria-pressed={selected ?? false} data-kind={kindId} onClick={onPress}>
      {Icon && <span className={cx("zr-chip-icon inline-flex flex-none", kindId && "text-(color:--kind)")} aria-hidden><Icon size={16} strokeWidth={1.6} /></span>}
      <span>{label}</span>
      {count !== undefined && <span className="zr-chip-count text-small text-fg-dim tabular-nums">{count}</span>}
    </button>
  )
}
