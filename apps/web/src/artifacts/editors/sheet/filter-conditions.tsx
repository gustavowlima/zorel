// The "Filtro" part of the column filter: conditions on a column, each a test chosen from the kind's table plus its
// operands; several are combined with AND and each can be removed. The tests themselves live in sheet-core (view.ts).
import { Close, Plus } from "@zorel/icons"
import { CONDITIONS, type Condition, type FilterKind } from "@zorel/sheet-core"
import { Field, IconButton, MenuRow, Select } from "@zorel/ui"
import { m } from "./messages"

/** The words of each condition id (one table, so a new test is one line here and one in sheet-core). */
const LABELS: Readonly<Record<string, () => string>> = {
  contains: () => m("condContains"), notContains: () => m("condNotContains"), equals: () => m("condEquals"), begins: () => m("condBegins"),
  ends: () => m("condEnds"), empty: () => m("condEmpty"), notEmpty: () => m("condNotEmpty"), eq: () => m("condEq"), neq: () => m("condNeq"),
  gt: () => m("condGt"), gte: () => m("condGte"), lt: () => m("condLt"), lte: () => m("condLte"), between: () => m("condBetween"),
  before: () => m("condBefore"), after: () => m("condAfter")
}
const OPERAND_TYPE: Readonly<Record<FilterKind, "text" | "date">> = { text: "text", number: "text", date: "date" }

export interface ConditionListProps {
  readonly kind: FilterKind
  readonly conditions: readonly Condition[]
  onChange(next: Condition[]): void
}

export function ConditionList({ kind, conditions, onChange }: ConditionListProps) {
  const defs = CONDITIONS[kind]
  const set = (i: number, patch: Partial<Condition>) => onChange(conditions.map((c, k) => (k === i ? { ...c, ...patch } : c)))
  const operandField = (i: number, key: "a" | "b", label: string, value: string | undefined) => (
    <Field key={key} label={label} hideLabel size="sm" type={OPERAND_TYPE[kind]} inputMode={kind === "number" ? "decimal" : undefined} value={value ?? ""} onChange={(v) => set(i, { [key]: v })} className="min-w-0 flex-1" />
  )
  return (
    <>
      {conditions.map((cond, i) => {
        const def = defs.find((d) => d.op === cond.op) ?? defs[0]!
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: conditions have no id of their own and are only appended or removed; every field is controlled, so no state sticks to a row
          // biome-ignore lint/a11y/useSemanticElements: the row must stay an <li> of the menu list; a <fieldset> is not a valid list child
          <li key={i} role="group" aria-label={m("filterConditionKind")} className="zr-menu-condition flex flex-col gap-1.5 rounded-inset border border-border p-1.5">
            <div className="flex items-center gap-1">
              <Select label={m("filterConditionKind")} size="sm" className="min-w-0 flex-1 [&>button]:w-full" options={defs.map((d) => ({ id: d.op, label: (LABELS[d.op] ?? (() => d.op))() }))} value={def.op} onChange={(op) => onChange(conditions.map((c, k) => (k === i ? { op } : c)))} />
              <IconButton icon={Close} iconSize={16} label={m("filterRemove")} onPress={() => onChange(conditions.filter((_, k) => k !== i))} />
            </div>
            {def.operands >= 1 && (
              <div className="flex gap-1.5">
                {operandField(i, "a", m("filterOperand"), cond.a)}
                {def.operands === 2 && operandField(i, "b", m("filterOperandTo"), cond.b)}
              </div>
            )}
          </li>
        )
      })}
      <MenuRow icon={Plus} label={m("filterAdd")} onPress={() => onChange([...conditions, { op: defs[0]!.op }])} />
    </>
  )
}
