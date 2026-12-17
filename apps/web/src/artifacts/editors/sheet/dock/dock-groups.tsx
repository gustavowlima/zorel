// The sheet's dock as Dock groups: groups of tools (history | text | align | colours | number | functions | panes | order), the rows
// of the "…" menu, and what each one does (ACTIONS, the same table as the keyboard and the context menus). A new tool is a line here.
import { Dock } from "../../../shared/dock"
import type { DockRow } from "../../../shared/dock-types"
import { menuIcon } from "../../../shared/menu-icons"
import { keys } from "../../../shared/shortcut"
import type { BorderKind, Format } from "@zorel/sheet-core"
import { ColorPicker, labelsFor, NONE, useRecents } from "../../../shared/color-picker"
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  TextColor,
  Bold,
  Ban,
  DecimalsFewer,
  DecimalsMore,
  Grid2x2,
  Grid3x3,
  Italic,
  PaintBucket,
  PanelBottom,
  PanelLeft,
  PanelRight,
  PanelTop,
  Redo,
  Sigma,
  Freeze,
  Rectangle,
  Strikethrough,
  Underline,
  Undo,
  WrapText,
  SortAsc,
  CommentIcon,
  type ZIcon
} from "@zorel/icons"
import type { ReactElement } from "react"
import { ACTIONS } from "../actions"
import { SIGMA } from "../functions"
import { m } from "../messages"
import { chordSpec } from "../style-keys"
import type { Sheet } from "../use-sheet"
import { cssOf, nameOf, PALETTE_ROW, patchOf, usedColors, type ColorField } from "../colors"

type Key = Parameters<typeof m>[0]
const run = (sheet: Sheet, id: string) => () => void ACTIONS[id]?.(sheet, { kind: "cell" })
const chord = (id: string) => {
  const spec = chordSpec(id)
  return spec ? { shortcut: keys(spec) } : {}
}
const row = (sheet: Sheet, id: string, label: string, extra: { icon?: ZIcon; checked?: boolean; disabled?: boolean; danger?: boolean } = {}): DockRow => {
  const icon = extra.icon ?? menuIcon(id)
  return { type: "row", id, label, ...(icon ? { icon } : {}), ...chord(id), ...(extra.checked !== undefined ? { checked: extra.checked } : {}), ...(extra.danger ? { danger: true } : {}), ...(extra.disabled ? { disabled: true } : {}), onPress: run(sheet, id) }
}

const FLAGS = [{ id: "bold", icon: Bold, label: "bold", flag: "b" }, { id: "italic", icon: Italic, label: "italic", flag: "i" }, { id: "underline", icon: Underline, label: "underline", flag: "u" }, { id: "strike", icon: Strikethrough, label: "strike", flag: "x" }] as const
const ALIGNS = [{ id: "align-left", al: "left", icon: AlignLeft, label: "alignLeft" }, { id: "align-center", al: "center", icon: AlignCenter, label: "alignCenter" }, { id: "align-right", al: "right", icon: AlignRight, label: "alignRight" }] as const
const BORDERS: ReadonlyArray<readonly [BorderKind, ZIcon, Key]> = [["all", Grid2x2, "borderAll"], ["outer", Rectangle, "borderOuter"], ["inner", Grid3x3, "borderInner"], ["bottom", PanelBottom, "borderBottom"], ["top", PanelTop, "borderTop"], ["left", PanelLeft, "borderLeft"], ["right", PanelRight, "borderRight"], ["none", Ban, "borderNone"]]
const FORMATS: ReadonlyArray<readonly [Format, Key]> = [["general", "formatAuto"], ["number", "formatNumber"], ["currency", "formatCurrency"], ["percent", "formatPercent"], ["date", "formatDate"], ["text", "formatText"]]
const OVERFLOW: ReadonlyArray<readonly [id: string, label: Key, danger?: boolean]> = [["row-above", "rowAbove"], ["row-below", "rowBelow"], ["col-left", "colLeft"], ["col-right", "colRight"], ["row-delete", "rowDelete", true], ["col-delete", "colDelete", true], ["clear-format", "clearFormat"], ["clear", "clearContent"], ["col-width-reset", "resetWidths"]]

const button = (sheet: Sheet, id: string, icon: ZIcon, label: string, extra: { pressed?: boolean; disabled?: boolean } = {}) => (
  <Dock.Button key={id} id={id} icon={icon} label={label} {...chord(id)} {...(extra.pressed !== undefined ? { pressed: extra.pressed } : {})} disabled={sheet.readOnly || extra.disabled === true} onPress={run(sheet, id)} />
)

/** A colour tool: the shared picker (palette, colours used in this sheet, the person's recents, a custom hex) under a glyph trigger. */
function ColorTool({ sheet, id, icon, field }: { sheet: Sheet; id: "textColor" | "fillColor"; icon: ZIcon; field: ColorField }) {
  const [recents, remember] = useRecents("sheet")
  const value = sheet.style[field] ?? NONE
  const used = usedColors(sheet.model.wb, field)
  const label = m(id)
  return (
    <ColorPicker value={value} onChange={(v) => sheet.setStyle(patchOf(field, v))} onCustom={remember} nameOf={nameOf} cssOf={cssOf} labels={labelsFor(label)}>
      <ColorPicker.Trigger icon={icon} />
      <ColorPicker.StandardPanel rows={[PALETTE_ROW]} used={used} recents={recents} usedLabel={m("usedColors")} />
    </ColorPicker>
  )
}

export function sheetGroups(sheet: Sheet): ReactElement[] {
  const { style, model, readOnly } = sheet
  const frozen = sheet.tab.freeze
  const align = ALIGNS.find((a) => a.al === style.al) ?? ALIGNS[0]
  const format: Format = style.f ?? "general"
  const formatName = m(FORMATS.find(([f]) => f === format)![1])
  return [
    <Dock.Group key="history" id="history" foldRank={5}>
      <Dock.Button id="undo" icon={Undo} label={m("undo")} shortcut={keys("Mod+Z")} disabled={readOnly || !model.canUndo()} onPress={model.undo} />
      <Dock.Button id="redo" icon={Redo} label={m("redo")} shortcut={keys("Mod+Shift+Z")} disabled={readOnly || !model.canRedo()} onPress={model.redo} />
    </Dock.Group>,
    <Dock.Group key="text" id="text">{FLAGS.map((f) => button(sheet, f.id, f.icon, m(f.label), { pressed: style[f.flag] === true }))}</Dock.Group>,
    <Dock.Group key="align" id="align" foldRank={4}>
      <Dock.Menu icon={align.icon} label={m("align")} disabled={readOnly} rows={ALIGNS.map((a) => row(sheet, a.id, m(a.label), { icon: a.icon, checked: style.al === a.al }))} />
      {button(sheet, "wrap", WrapText, m("wrap"), { pressed: style.wr === true })}
    </Dock.Group>,
    <Dock.Group key="colors" id="colors">
      <ColorTool sheet={sheet} id="textColor" icon={TextColor} field="tc" />
      <ColorTool sheet={sheet} id="fillColor" icon={PaintBucket} field="fc" />
    </Dock.Group>,
    <Dock.Group key="borders" id="borders" foldRank={6}>
      <Dock.Menu icon={Grid2x2} label={m("borders")} disabled={readOnly} rows={BORDERS.map(([kind, icon, label]): DockRow => ({ type: "row", id: `border:${kind}`, label: m(label), icon, onPress: () => sheet.setStyle({}, kind) }))} />
    </Dock.Group>,
    <Dock.Group key="number" id="number">
      <Dock.Menu label={m("numberFormat")} text={formatName} disabled={readOnly} rows={FORMATS.map(([f, label]) => row(sheet, `format-${f}`, m(label), { checked: f === format }))} />
    </Dock.Group>,
    <Dock.Group key="decimals" id="decimals" foldRank={3}>
      {button(sheet, "decimals-less", DecimalsFewer, m("decimalsLess"))}
      {button(sheet, "decimals-more", DecimalsMore, m("decimalsMore"))}
    </Dock.Group>,
    <Dock.Group key="functions" id="functions" foldRank={2}>
      <Dock.Menu icon={Sigma} label={m("functions")} disabled={readOnly} rows={SIGMA.map(({ id, label }): DockRow => ({ type: "row", id: `fn:${id}`, label: m(label), icon: Sigma, onPress: () => sheet.insertFunction(id) }))} />
    </Dock.Group>,
    <Dock.Group key="comment" id="comment" foldRank={7}>
      <Dock.Button id="comment" icon={CommentIcon} label={m("commentOn")} shortcut={keys("Mod+Alt+M")} disabled={!sheet.canComment} onPress={run(sheet, "comment")} />
    </Dock.Group>,
    <Dock.Group key="panes" id="panes" foldRank={1}>
      <Dock.Menu icon={Freeze} label={m("freeze")} disabled={readOnly} rows={[row(sheet, "freeze-row", m("freezeRow"), { checked: frozen?.rows === 1 }), row(sheet, "freeze-col", m("freezeCol"), { checked: frozen?.cols === 1 }), row(sheet, "unfreeze", m("unfreeze"), { checked: false })]} />
      <Dock.Menu icon={SortAsc} label={m("sort")} disabled={readOnly} rows={[row(sheet, "sort-asc", m("sortAsc")), row(sheet, "sort-desc", m("sortDesc"))]} />
    </Dock.Group>
  ]
}

/** The "…" menu: structure and clearing. */
export function overflowRows(sheet: Sheet): DockRow[] {
  // Filters are the person's own view, so clearing them works on a read-only sheet too.
  return [...OVERFLOW.map(([id, label, danger]) => row(sheet, id, m(label), { disabled: sheet.readOnly, danger: danger === true })), row(sheet, "filters-clear", m("clearAllFilters"), { disabled: sheet.view.filters === 0 })]
}
