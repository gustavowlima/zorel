import type { Table } from "./types.ts"
import { starterTable } from "./defaults.ts"

/** Deterministic ids: a1, a2, ... */
export const counter = (prefix = "a") => { let n = 0; return () => `${prefix}${++n}` }

/** The starter table with ids t1.. (Title f=a1? see ids below) and a fixed clock. */
export const sample = (): Table => starterTable(counter("s"))
export const ids = (t: Table) => ({ title: t.fields[0]!.id, status: t.fields[1]!.id, date: t.fields[2]!.id, todo: t.fields[1]!.options![0]!.id, doing: t.fields[1]!.options![1]!.id, done: t.fields[1]!.options![2]!.id })
