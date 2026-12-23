// The dialogs of the sheet: the size of rows or columns, the options of a dropdown and the conditional formatting rules. Each one
// writes with the same ops the agent uses.
import { Trash } from "@zorel/icons"
import { boundsOf, CONDITIONS, PALETTE, parseInput, parseStyle, type Condition, type FilterKind } from "@zorel/sheet-core"
import { locale } from "@zorel/i18n"
import { Button, Dialog, DialogActions, DialogBody, DialogForm, Field, IconButton, PromptDialog, Segmented, Select, cx } from "@zorel/ui"
import { useState } from "react"
import { NONE } from "../../shared/color-picker"
import { rangeOf, rangesOf } from "./actions"
import { cellAttrs, cellBackground, CELL_LOOK, customColors } from "./cell-style"
import { cssOf, nameOf } from "./colors"
import { conditionText, ConditionFields } from "./filter-conditions"
import { MAX_COL_W, MIN_COL_W, MIN_ROW_H } from "./layout"
import { m } from "./messages"
import { rangeText } from "./selection"
import type { Sheet, SheetDialog } from "./use-sheet"

/** The dialog the sheet asks for, if any. */
export function SheetDialogs({ sheet }: { sheet: Sheet }) {
  const { dialog } = sheet
  if (dialog?.kind === "size") return <SizeDialog sheet={sheet} block={dialog} />
  if (dialog?.kind === "list") return <ListDialog sheet={sheet} />
  return dialog?.kind === "rules" ? <RulesDialog sheet={sheet} /> : null
}

function SizeDialog({ sheet, block: { axis, at, count } }: { sheet: Sheet; block: Extract<SheetDialog, { kind: "size" }> }) {
  const [error, setError] = useState<string>()
  const least = axis === "cols" ? MIN_COL_W : MIN_ROW_H
  const { tab } = sheet
  const now = (axis === "cols" ? tab.widths : tab.heights)?.[tab[axis][at - 1]!]
  const close = () => sheet.openDialog(null)
  const submit = (text: string) => {
    const size = text === "" ? null : Number(text)
    if (size !== null && !(size >= least && size <= MAX_COL_W)) return setError(m("sizeError", { min: least, max: MAX_COL_W }))
    sheet.structure([{ op: "resize", tab: tab.name, axis, at, count, size }])
    close()
  }
  return <PromptDialog isOpen title={m(axis === "cols" ? "colSizeTitle" : "rowSizeTitle")} label={m("sizeLabel")} initial={now === undefined ? "" : String(now)} {...(error ? { error } : {})} confirm={m("apply")} cancel={m("cancel")} onSubmit={submit} onCancel={close} />
}

function ListDialog({ sheet }: { sheet: Sheet }) {
  const { model, tab, sel, style } = sheet
  const current = model.optionsAt(tab, sel.focus.r, sel.focus.c)
  const [text, setText] = useState((current ?? []).join("\n"))
  const options = [...new Set(text.split("\n").map((line) => line.trim()).filter(Boolean))]
  const close = () => sheet.openDialog(null)
  // The cell keeps its dropdown, so every cell that has it gets the new options.
  const id = current ? style.k?.slice("list:".length) : undefined
  const write = (type: "list" | "none") => {
    sheet.structure(rangesOf(sheet).map((range) => (type === "list" ? { op: "cell_type", range, type, options, ...(id ? { list: id } : {}) } : { op: "cell_type", range, type })))
    close()
  }
  const problem = options.length > 200 || options.some((o) => o.length > 200) ? m("listLimit") : undefined
  return (
    <Dialog isOpen title={m("listTitle", { range: rangeText(sheet.rect) })} onClose={close}>
      <DialogForm onSubmit={(e) => (e.preventDefault(), options.length && !problem && write("list"))}>
        <Field label={m("listOptions")} description={m(current ? "listShared" : "listHint")} multiline autoFocus value={text} onChange={setText} {...(problem ? { error: problem } : {})} />
        <DialogActions>
          {current && <Button variant="ghost" className="mr-auto" onPress={() => write("none")}>{m("listRemove")}</Button>}
          <Button variant="ghost" onPress={close}>{m("cancel")}</Button>
          <Button variant="primary" type="submit" isDisabled={!options.length || !!problem}>{m("apply")}</Button>
        </DialogActions>
      </DialogForm>
    </Dialog>
  )
}

const KINDS: ReadonlyArray<{ readonly id: FilterKind; readonly label: "formatText" | "formatNumber" | "formatDate" }> = [{ id: "number", label: "formatNumber" }, { id: "text", label: "formatText" }, { id: "date", label: "formatDate" }]

/** The operands as the rule stores them (numbers in English), or null while one is missing or not a number. */
function operands(kind: FilterKind, cond: Condition): { a?: string; b?: string } | null {
  const needs = CONDITIONS[kind].find((d) => d.op === cond.op)?.operands ?? 0
  const read = (raw = ""): string | null => {
    if (kind !== "number") return raw.trim() || null
    const typed = parseInput(raw, locale())
    return "value" in typed && typeof typed.value === "number" ? String(typed.value) : null
  }
  const [a, b] = [read(cond.a), read(cond.b)]
  if ((needs >= 1 && a === null) || (needs === 2 && b === null)) return null
  return { ...(needs >= 1 ? { a: a! } : {}), ...(needs === 2 ? { b: b! } : {}) }
}

const swatches = () => [NONE, ...PALETTE].map((id) => ({ id, label: nameOf(id), mark: <span className={cx("size-3.5 rounded-full", id === NONE && "border border-border-strong")} style={{ background: cssOf(id) }} aria-hidden /> }))

/** How a cell with a style looks. */
function Sample({ s }: { s: string }) {
  const attrs = cellAttrs(s)
  return <span aria-hidden className={cx(CELL_LOOK, cellBackground(attrs, undefined, true), "static h-7 w-16 flex-none justify-center rounded-tag border")} {...attrs} style={customColors(s)}>123</span>
}

function RulesDialog({ sheet }: { sheet: Sheet }) {
  const { tab, rect } = sheet
  const [kind, setKind] = useState<FilterKind>("number")
  const [cond, setCond] = useState<Condition>({ op: "gt" })
  const [fill, setFill] = useState("green")
  const [color, setColor] = useState(NONE)
  const rules = Object.entries(tab.rules ?? {}).sort(([, x], [, y]) => x.n - y.n)
  const close = () => sheet.openDialog(null)
  const values = operands(kind, cond)
  const add = () => {
    if (!values || (fill === NONE && color === NONE)) return
    sheet.structure([{ op: "add_rule", range: rangeOf(sheet, rect), when: cond.op as "gt", ...values, ...(fill !== NONE ? { fillColor: fill } : {}), ...(color !== NONE ? { textColor: color } : {}) }])
    setCond({ op: cond.op })
  }
  return (
    <Dialog isOpen title={m("rulesTitle")} onClose={close}>
      {rules.length > 0 && (
        <ul className="m-0 flex max-h-60 list-none flex-col gap-1 overflow-y-auto p-0" aria-label={m("rulesList")}>
          {rules.map(([id, rule]) => {
            const at = boundsOf(tab, rule.area)
            const { tc, fc } = parseStyle(rule.s)
            const text = conditionText(rule.when)
            return (
              <li key={id} className="flex items-center gap-3 rounded-item bg-control py-1.5 pr-1.5 pl-2 text-small">
                <Sample s={rule.s} />
                <span className="min-w-0 flex-1 truncate" title={[fc, tc].filter((c) => c !== undefined).map(nameOf).join(", ")}>{text}</span>
                <span className="flex-none text-fg-muted">{at ? rangeText(at) : ""}</span>
                <IconButton icon={Trash} iconSize={16} label={m("ruleDelete", { rule: text })} onPress={() => sheet.structure([{ op: "delete_rule", tab: tab.name, rule: id }])} />
              </li>
            )
          })}
        </ul>
      )}
      {rules.length > 1 && <DialogBody>{m("rulesOrder")}</DialogBody>}
      <DialogForm onSubmit={(e) => (e.preventDefault(), add())}>
        <DialogBody>{m("ruleNew", { range: rangeText(rect) })}</DialogBody>
        <Segmented label={m("ruleKind")} options={KINDS.map((k) => ({ id: k.id, label: m(k.label) }))} value={kind} onChange={(id) => (setKind(id as FilterKind), setCond({ op: CONDITIONS[id as FilterKind][id === "number" ? 2 : 0]!.op }))} />
        <div className="flex flex-col gap-1.5"><ConditionFields kind={kind} value={cond} onChange={setCond} /></div>
        <div className="flex gap-3">
          {([["fillColor", fill, setFill], ["textColor", color, setColor]] as const).map(([label, value, set]) => (
            // biome-ignore lint/a11y/noLabelWithoutControl: the select inside is the control; it names itself too
            <label key={label} className="flex min-w-0 flex-1 flex-col gap-1.5 text-small text-fg-secondary">
              {m(label)}
              <Select label={m(label)} className="[&>button]:w-full" options={swatches()} value={value} onChange={set} />
            </label>
          ))}
        </div>
        <DialogActions>
          <Button variant="ghost" onPress={close}>{m("close")}</Button>
          <Button variant="primary" type="submit" isDisabled={!values || (fill === NONE && color === NONE)}>{m("ruleAdd")}</Button>
        </DialogActions>
      </DialogForm>
    </Dialog>
  )
}
