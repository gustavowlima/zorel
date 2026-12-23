// Conditional formatting (the tab's `rules`): which cells an area holds now, and the style the rules add to a cell. The tests are the
// column filter's (view.ts). A rule's operands are stored as English text, so a rule means the same in every language.
import { formatCell } from "./format"
import type { Locale } from "./locale"
import { parseStyle, patchStyle, type Style } from "./style"
import type { Area, Axis, Rule, Tab, Value } from "./types"
import { CONDITIONS, passes, type Condition, type FilterKind } from "./view"

const AXES: readonly Axis[] = ["rows", "cols"]
export type Bounds = { r1: number; c1: number; r2: number; c2: number }

/** Where an area is now, or null when an end of it is gone. */
export function boundsOf(tab: Tab, area: Area): Bounds | null {
  const [rows, cols] = AXES.map((axis) => {
    const ends = area[axis]
    return ends ? ends.map((id) => tab[axis].indexOf(id)) : [0, tab[axis].length - 1]
  }) as [number[], number[]]
  const [r1, r2, c1, c2] = [rows[0]!, rows[1]!, cols[0]!, cols[1]!]
  return Math.min(r1, r2, c1, c2) < 0 ? null : { r1: Math.min(r1, r2), r2: Math.max(r1, r2), c1: Math.min(c1, c2), c2: Math.max(c1, c2) }
}

/** The area of a block of cells; an axis it covers whole is left out, so rows and columns added later are in it too. */
export function areaOf(tab: Tab, b: Bounds): Area {
  const whole = { rows: b.r1 === 0 && b.r2 >= tab.rows.length - 1, cols: b.c1 === 0 && b.c2 >= tab.cols.length - 1 }
  return { ...(whole.rows ? {} : { rows: [tab.rows[b.r1]!, tab.rows[b.r2]!] }), ...(whole.cols ? {} : { cols: [tab.cols[b.c1]!, tab.cols[b.c2]!] }) }
}

/** The first and last of `ids[a..b]` still in `next`, not counting the ones that moved away (unless all of them moved): how a block survives a move or a delete. */
export function keepEnds(ids: readonly string[], next: readonly string[], [a, b]: readonly [string, string], moved: ReadonlySet<string>): [string, string] | null {
  const [i, j] = [ids.indexOf(a), ids.indexOf(b)]
  if (i < 0 || j < 0) return null
  const block = ids.slice(Math.min(i, j), Math.max(i, j) + 1)
  const stayed = block.filter((id) => !moved.has(id))
  const kept = new Set(stayed.length ? stayed : block)
  const left = next.filter((id) => kept.has(id))
  return left.length ? [left[0]!, left[left.length - 1]!] : null
}

const ISO = /^\d{4}-\d{2}-\d{2}$/
/** The kind of value a condition tests, told by the condition itself ("between" is on dates when its operand is one). */
export function kindOfCondition({ op, a }: Condition): FilterKind {
  const has = (kind: FilterKind) => CONDITIONS[kind].some((def) => def.op === op)
  return has("date") && ISO.test(a ?? "") ? "date" : has("number") ? "number" : "text"
}

/** The rules of a tab ready to ask about many cells: the style id a cell is drawn with, from its own and its value. */
export function ruleStyler(tab: Tab, locale: Locale): ((r: number, c: number, own: string | undefined, value: Value) => string | undefined) | null {
  const rules = Object.values(tab.rules ?? {})
    .sort((x, y) => y.n - x.n) // the lowest is applied last, so it wins
    .flatMap((rule: Rule) => {
      const at = boundsOf(tab, rule.area)
      return at ? [{ at, when: rule.when, kind: kindOfCondition(rule.when), style: parseStyle(rule.s) }] : []
    })
  if (!rules.length) return null
  return (r, c, own, value) => {
    let look: Style = {}
    for (const { at, when, kind, style } of rules) {
      if (r < at.r1 || r > at.r2 || c < at.c1 || c > at.c2) continue
      if (passes(when, { value, text: value === null ? "" : formatCell(value, own, locale) }, kind, "en")) look = { ...look, ...style }
    }
    return patchStyle(own, look)
  }
}
