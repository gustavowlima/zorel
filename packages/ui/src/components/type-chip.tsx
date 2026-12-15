import type { ZIcon } from "@zorel/icons"
import { cx } from "../cx.ts"

/** The kind of an artifact as a small chip (icon and word). `overlay` is the translucent one that sits on a thumbnail. */
export function TypeChip({ icon: Icon, label, overlay = false, className }: { icon: ZIcon; label: string; overlay?: boolean; className?: string }) {
  return (
    <span className={cx("zr-type-chip inline-flex items-center gap-1 rounded-tag bg-control px-1.5 py-0.5 text-label leading-label whitespace-nowrap text-fg-muted data-[overlay]:bg-[color-mix(in_srgb,var(--color-bg-surface)_78%,transparent)] data-[overlay]:text-fg data-[overlay]:backdrop-blur-sm", className)} data-overlay={overlay || undefined}>
      <Icon size={12} strokeWidth={1.8} aria-hidden />
      {label}
    </span>
  )
}
