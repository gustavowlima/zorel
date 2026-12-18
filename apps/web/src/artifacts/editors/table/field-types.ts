// What the editor knows about each field type besides how its cells work (cells.tsx): its icon, its first width and its name.
// One table by type; an unknown type (a newer file) gets the plain defaults.
import type { Field } from "@zorel/table-core"
import { Calendar, Select, Hash, Checkbox, TextIcon, type ZIcon } from "@zorel/icons"
import { m } from "./messages"

export const TYPE_ICON: Readonly<Record<string, ZIcon>> = { text: TextIcon, number: Hash, select: Select, date: Calendar, checkbox: Checkbox }
const TYPE_WIDTH: Readonly<Record<string, number>> = { text: 280, number: 120, select: 180, date: 160, checkbox: 110 }
export const MIN_WIDTH = 72
export const MAX_WIDTH = 720
export const GUTTER = 48
export const ADD_FIELD = 56

export const iconOf = (type: string): ZIcon => TYPE_ICON[type] ?? TextIcon
export const typeName = (type: string): string => (Object.hasOwn(TYPE_ICON, type) ? m(`type_${type}` as "type_text") : type)
export const widthOf = (field: Field, widths: Readonly<Record<string, number>> | undefined): number => widths?.[field.id] ?? field.width ?? TYPE_WIDTH[field.type] ?? 180
export const clampWidth = (px: number): number => Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.round(px)))
/** The columns of a row: the gutter, one track per field, and a last one that takes the rest (the add-field button sits in it). */
export const templateOf = (widths: readonly number[]): string => `${GUTTER}px ${widths.map((w) => `${w}px`).join(" ")} minmax(${ADD_FIELD}px, 1fr)`
export const totalWidth = (widths: readonly number[]): number => GUTTER + widths.reduce((a, b) => a + b, 0) + ADD_FIELD
