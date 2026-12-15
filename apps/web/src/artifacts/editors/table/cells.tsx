// One dictionary for what a cell looks like and how it is edited: CELLS[type]. The grid never branches on a type; a new type
// is one entry here (and one in table-core's FIELD_TYPES). The pure parts (the draft a cell opens with, what a draft stores)
// are exported for tests.
import type { Field, Value } from "@zorel/table-core"
import { Check } from "@zorel/icons"
import type { ComponentType } from "react"
import { m } from "./messages"
import { dayText, numberText } from "./draft"
import { DraftEditor } from "./draft-editor"
import { SelectEditor } from "./select-editor"
import { Tag } from "./tag"
import type { OptionApi } from "./options"

export interface CellEditorProps {
  readonly field: Field
  readonly value: Value | undefined
  /** The character that opened the editor (typing on a selected cell), or undefined (Enter, a double click). */
  readonly seed: string | undefined
  readonly options: OptionApi
  /** `key` says how the commit was asked: Enter and Tab move the selection after it. */
  onCommit(value: Value | null, key?: "Enter" | "Tab"): void
  onCancel(): void
}

export interface CellKind {
  /** Numbers sit at the end of the cell. */
  readonly align?: "end"
  /** A printable key on a selected cell opens the editor with that character. */
  readonly typing: boolean
  /** What an empty cell shows (an empty box for a checkbox); absent: nothing. */
  readonly blank?: Value
  /** A non-empty value. */
  Display: ComponentType<{ value: Value; field: Field }>
  /** The editor that replaces the display; absent for a type that toggles in place. */
  Editor?: ComponentType<CellEditorProps>
  /** Space on a selected cell: the next value (null empties), for a type with no editor of its own. */
  toggle?(value: Value | undefined): Value | null
}

const Plain = ({ value }: { value: Value }) => <span className="min-w-0 whitespace-pre-wrap wrap-anywhere">{String(value)}</span>
const Num = ({ value }: { value: Value }) => <span className="min-w-0 whitespace-pre-wrap wrap-anywhere">{numberText(Number(value))}</span>
const Day = ({ value }: { value: Value }) => <span className="min-w-0 whitespace-pre-wrap wrap-anywhere">{dayText(String(value))}</span>
const Pill = ({ value, field }: { value: Value; field: Field }) => {
  const option = field.options?.find((o) => o.id === value)
  return option ? <Tag option={option} /> : <span className="min-w-0 whitespace-pre-wrap text-fg-dim wrap-anywhere">{String(value)}</span>
}
const Box = ({ value }: { value: Value }) => (
  <span data-check data-on={value === true || undefined} className="inline-flex size-4 items-center justify-center rounded-[4px] border-[1.5px] border-fg-dim text-on-accent transition-[background-color,border-color] duration-(--dur-fast) ease-out data-[on]:border-accent data-[on]:bg-accent motion-reduce:transition-none" role="img" aria-label={value === true ? m("checked") : m("unchecked")}>
    {value === true && <Check size={12} aria-hidden />}
  </span>
)

const Text = (p: CellEditorProps) => <DraftEditor {...p} control="textarea" />
const Number_ = (p: CellEditorProps) => <DraftEditor {...p} control="input" inputMode="decimal" />
const Date_ = (p: CellEditorProps) => <DraftEditor {...p} control="input" type="date" commitOnChange />

export const CELLS: Readonly<Record<string, CellKind>> = {
  text: { typing: true, Display: Plain, Editor: Text },
  number: { align: "end", typing: true, Display: Num, Editor: Number_ },
  select: { typing: true, Display: Pill, Editor: SelectEditor },
  date: { typing: false, Display: Day, Editor: Date_ },
  checkbox: { typing: false, blank: false, Display: Box, toggle: (v) => (v === true ? false : true) }
}

/** A field of a type this build has no entry for shows its raw value (the table is read-only then). */
const UNKNOWN: CellKind = { typing: false, Display: Plain }
export const cellOf = (field: Field): CellKind => (Object.hasOwn(CELLS, field.type) ? CELLS[field.type]! : UNKNOWN)
