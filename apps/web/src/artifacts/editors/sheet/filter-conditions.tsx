// The "Filtro" part of the column filter: conditions on a column, each a test chosen from the kind's table plus its
// operands; several are combined with AND and each can be removed. The tests themselves live in sheet-core (view.ts).
import { Close, Plus } from "@zorel/icons"
import { CONDITIONS, type Condition, type FilterKind } from "@zorel/sheet-core"
import { Field, IconButton, MenuRow, Select } from "@zorel/ui"
import type { ReactNode } from "react"
import { m } from "./messages"

/** The words of each condition id (one table, so a new test is one line here and one in sheet-core). */
const LABELS: Readonly<Record<string, () => string>> = {
  contains: () => m("condContains"), notContains: () => m("condNotContains"), equals: () => m("condEquals"), begins: () => m("condBegins"),
  ends: () => m("condEnds"), empty: () => m("condEmpty"), notEmpty: () => m("condNotEmpty"), eq: () => m("condEq"), neq: () => m("condNeq"),
  gt: () => m("condGt"), gte: () => m("condGte"), lt: () => m("condLt"), lte: () => m("condLte"), between: () => m("condBetween"),
  before: () => m("condBefore"), after: () => m("condAfter")
}
/** A condition in words: "Greater than 10". */
export const conditionText = ({ op, a, b }: Condition): string => [(LABELS[op] ?? (() => op))(), ...(b ? [a, "–", b] : a ? [a] : [])].join(" ")
const OPERAND_TYPE: Readonly<Record<FilterKind, "text" | "date">> = { text: "text", number: "text", date: "date" }

/** One condition: its test and the values it needs. `children` sit at the end of the test's line. */
export function ConditionFields({ kind, value, onChange, children }: { readonly kind: FilterKind; readonly value: Condition; onChange(next: Condition): void; readonly children?: ReactNode }) {
  const defs = CONDITIONS[kind]
  const def = defs.find((d) => d.op === value.op) ?? defs[0]!
  const operand = (key: "a" | "b", label: string) => (
    <Field key={key} label={label} hideLabel size="sm" type={OPERAND_TYPE[kind]} inputMode={kind === "number" ? "decimal" : undefined} value={value[key] ?? ""} onChange={(v) => onChange({ ...value, [key]: v })} className="min-w-0 flex-1" />
  )
  return (
    <>
      <div className="flex items-center gap-1">
        <Select label={m("filterConditionKind")} size="sm" className="min-w-0 flex-1 [&>button]:w-full" options={defs.map((d) => ({ id: d.op, label: (LABELS[d.op] ?? (() => d.op))() }))} value={def.op} onChange={(op) => onChange({ op })} />
        {children}
      </div>
      {def.operands >= 1 && (
        <div className="flex gap-1.5">
          {operand("a", m("filterOperand"))}
          {def.operands === 2 && operand("b", m("filterOperandTo"))}
        </div>
      )}
    </>
  )
}

export interface ConditionListProps {
  readonly kind: FilterKind
  readonly conditions: readonly Condition[]
  onChange(next: Condition[]): void
}

export function ConditionList({ kind, conditions, onChange }: ConditionListProps) {
  return (
    <>
      {conditions.map((cond, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: conditions have no id of their own and are only appended or removed; every field is controlled, so no state sticks to a row
        <li key={i} role="group" aria-label={m("filterConditionKind")} className="zr-menu-condition flex flex-col gap-1.5 rounded-block border border-border p-1.5">
          <ConditionFields kind={kind} value={cond} onChange={(next) => onChange(conditions.map((c, k) => (k === i ? next : c)))}>
            <IconButton icon={Close} iconSize={16} label={m("filterRemove")} onPress={() => onChange(conditions.filter((_, k) => k !== i))} />
          </ConditionFields>
        </li>
      ))}
      <MenuRow icon={Plus} label={m("filterAdd")} onPress={() => onChange([...conditions, { op: CONDITIONS[kind][0]!.op }])} />
    </>
  )
}
