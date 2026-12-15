// Which groups of a dock fold into the "…" menu, and what the menu holds. Pure, tested.
import type { ZIcon } from "@zorel/icons"
import type { DockRow } from "./dock-types"

/** What a button contributes when its group folds: a row, checked while pressed. */
export interface ButtonFacts {
  readonly id: string
  readonly label: string
  readonly icon?: ZIcon
  readonly shortcut?: string
  readonly pressed?: boolean
  readonly disabled?: boolean
  readonly onPress: () => void
}

export const buttonRow = (b: ButtonFacts): DockRow => ({ type: "row", id: b.id, label: b.label, ...(b.icon ? { icon: b.icon } : {}), ...(b.shortcut ? { shortcut: b.shortcut } : {}), ...(b.pressed !== undefined ? { checked: b.pressed } : {}), ...(b.disabled ? { disabled: true } : {}), onPress: b.onPress })

/** A dropdown becomes a section of its rows; a panel-only dropdown becomes nothing. */
export const menuRows = (label: string, rows: readonly DockRow[] | undefined): DockRow[] => (rows ? [{ type: "section", label }, ...rows] : [])

export interface FoldGroup {
  readonly id: string
  /** Absent: never folds. Lower folds first. */
  readonly foldRank?: number
  readonly rows: readonly DockRow[]
}

/** How many groups can fold at most. */
export const foldable = (groups: readonly FoldGroup[]) => groups.filter((group) => group.foldRank !== undefined).length

export interface Split {
  /** Ids of the folded groups. */
  readonly gone: ReadonlySet<string>
  /** The "…" menu: the folded groups' rows, a separator, then the always-there rows. */
  readonly rows: readonly DockRow[]
}

/** Fold the `count` groups of lowest rank. */
export function split(groups: readonly FoldGroup[], count: number, extra: readonly DockRow[] = []): Split {
  const order = groups.filter((group) => group.foldRank !== undefined).sort((a, b) => a.foldRank! - b.foldRank!).slice(0, count)
  const gone = new Set(order.map((group) => group.id))
  const folded = groups.filter((group) => gone.has(group.id)).flatMap((group) => group.rows)
  const parts = [folded, extra].filter((part) => part.length)
  const rows = parts.flatMap((part, i): DockRow[] => (i === 0 ? [...part] : [{ type: "separator" }, ...part]))
  return { gone, rows }
}
