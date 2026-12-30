// A page that is still loading draws the shape of what is coming, softly pulsing, instead of a spinner: no layout jump
// when the data lands. `rows` stacked blocks of varying width; one status for screen readers.
import type { CSSProperties } from "react"
import { cx } from "../cx"
import { SettingRow, SettingsCard } from "./settings"

const ROW = {
  row: "h-(--row-h)",
  line: "h-3.5 rounded-full"
} as const

const WIDTHS = ["100%", "88%", "94%", "76%", "100%", "82%"]

export function Skeleton({ rows = 3, row = "row", label, className }: { rows?: number; row?: "row" | "line"; label: string; className?: string }) {
  return (
    <div className={cx("zr-skel-list flex w-full flex-col gap-2", className)} role="status" aria-busy="true" aria-label={label}>
      {Array.from({ length: rows }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: identical placeholder blocks with no data; only their count is meaningful
        <span key={i} className={cx("zr-skel relative block w-(--w) overflow-hidden rounded-card bg-surface", "after:absolute after:inset-0 after:animate-sweep after:bg-linear-to-r after:from-transparent after:via-shimmer after:to-transparent after:content-[''] after:[transform:translateX(-100%)] motion-reduce:after:animate-none motion-off:after:hidden", ROW[row])} style={{ "--w": WIDTHS[i % WIDTHS.length] } as CSSProperties} />
      ))}
    </div>
  )
}

/** One quiet bar the size of a line of text: the piece every settings skeleton is built from. */
export function SkeletonBar({ w, h = "h-3.5", className }: { w: string; h?: string; className?: string }) {
  return <span className={cx("zr-skel relative block max-w-full overflow-hidden rounded-full bg-control", h, className)} style={{ "--w": w } as CSSProperties} aria-hidden />
}

/** One setting row as it will look: a name bar, a hint bar (`lines` 2, the default, or 1 for a row with no hint) and a control. `seed` varies the widths between rows. */
export function SkeletonRow({ lines = 2, seed = 0 }: { lines?: 1 | 2; seed?: number }) {
  return <SettingRow title={<SkeletonBar w={`${9 + (seed % 3) * 3}rem`} />} hint={lines === 2 ? <SkeletonBar w={`${16 + (seed % 4) * 4}rem`} h="h-3" /> : undefined} control={<SkeletonBar w="5.5rem" h="h-(--control-h-sm)" className="rounded-control" />} />
}

/** `count` skeleton rows, for a place that is already inside a group's card. One status for screen readers. */
export function SkeletonRows({ count = 1, lines = 2, label, seed = 0 }: { count?: number; lines?: 1 | 2; label: string; seed?: number }) {
  return (
    <div role="status" aria-busy="true" aria-label={label}>
      {Array.from({ length: count }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: identical placeholder rows with no data
        <SkeletonRow key={i} lines={lines} seed={seed + i} />
      ))}
    </div>
  )
}

/** A settings page that is still loading, drawn as the groups it will hold: each number is a group with that many rows (a title
 * bar over a card of rows), built from the parts above and the real `SettingsCard`, so the shape matches the page. */
export function SettingsSkeleton({ groups = [3], label }: { groups?: readonly number[]; label: string }) {
  return (
    <div className="flex w-full flex-col gap-6" role="status" aria-busy="true" aria-label={label}>
      {groups.map((rows, g) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: identical placeholder groups with no data
        <div key={g} className="flex flex-col gap-2">
          <SkeletonBar w="9rem" h="h-5" />
          <SettingsCard>
            {Array.from({ length: rows }, (_, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: identical placeholder rows with no data
              <SkeletonRow key={i} seed={g + i} />
            ))}
          </SettingsCard>
        </div>
      ))}
    </div>
  )
}
