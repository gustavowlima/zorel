// What's wrong with a tool's arguments, by the tool's input schema (crates/zorel-model routines/flow/rules.rs): the form
// and the JSON mode refuse the same things before the engine does. A value taken from an earlier step ({"$from": …})
// is checked by the engine, not here. Also: which tool lists an id field's things, the fields a step offers the steps
// after it, and the caret completions of the JSON mode.
import { t } from "@zorel/i18n"
import { refOf } from "./model"

export type Schema = Record<string, unknown>
type Prop = Record<string, unknown>

export type ArgProblem =
  | { kind: "notObject" }
  | { kind: "missing"; field: string }
  | { kind: "unknown"; field: string }
  | { kind: "oneOf"; field: string; values: string }
  | { kind: "wrongType"; field: string; type: string }
  | { kind: "whole"; field: string }
  | { kind: "min"; field: string; n: number }
  | { kind: "max"; field: string; n: number }
  | { kind: "required" }

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v)

/** The field it's about, when it's on one. */
const problemKey = (p: ArgProblem): string | undefined => ("field" in p && p.kind !== "missing" ? p.field : undefined)

/** What's wrong without the field's name (shown under that field). */
export function said(p: ArgProblem): string {
  switch (p.kind) {
    case "notObject": return t("flows.form.notObject")
    case "missing": return t("flows.form.missing", { field: p.field })
    case "unknown": return t("flows.form.unknown", { field: p.field })
    case "oneOf": return t("flows.form.oneOf", { values: p.values })
    case "wrongType": return t("flows.form.wrongType", { type: p.type })
    case "whole": return t("flows.form.whole")
    case "min": return t("flows.form.min", { n: p.n })
    case "max": return t("flows.form.max", { n: p.n })
    case "required": return t("flows.form.required")
  }
}

/** With the field's name in front, when it has one. */
export function problemText(p: ArgProblem): string {
  const key = problemKey(p)
  return key !== undefined && p.kind !== "unknown" ? `${key}: ${said(p)}` : said(p)
}

/** JSON's own name for a value's type, integers apart (a schema says "integer" or "number"). */
function typeOf(v: unknown): string {
  if (v === null) return "null"
  if (Array.isArray(v)) return "array"
  if (typeof v === "number") return Number.isInteger(v) ? "integer" : "number"
  return typeof v
}

function fieldProblem(key: string, prop: Prop, v: unknown): ArgProblem | undefined {
  const choices = prop.enum
  if (Array.isArray(choices) && choices.length > 0) {
    if (choices.some((c) => JSON.stringify(c) === JSON.stringify(v))) return undefined
    return { kind: "oneOf", field: key, values: choices.map((c) => JSON.stringify(c)).join(", ") }
  }
  if (typeof prop.type === "string") {
    const got = typeOf(v)
    if (got !== prop.type && !(prop.type === "number" && got === "integer")) return { kind: "wrongType", field: key, type: prop.type }
  }
  if (typeof v !== "number") return undefined
  if (prop.type === "integer" && !Number.isInteger(v)) return { kind: "whole", field: key }
  if (typeof prop.minimum === "number" && v < prop.minimum) return { kind: "min", field: key, n: prop.minimum }
  if (typeof prop.maximum === "number" && v > prop.maximum) return { kind: "max", field: key, n: prop.maximum }
  return undefined
}

/** What's wrong with one field of the form as it stands (undefined: nothing, or a value from an earlier step). */
export function fieldProblemOf(key: string, prop: Prop, required: boolean, v: unknown): ArgProblem | undefined {
  if (v === undefined || v === null || v === "") return required ? { kind: "required" } : undefined
  if (refOf(v)) return undefined
  return fieldProblem(key, prop, v)
}

/** Every problem with `args` under `schema`: the required fields missing first, then each field that's wrong. */
export function argProblems(schema: Schema, args: unknown): ArgProblem[] {
  if (!isObject(args)) return [{ kind: "notObject" }]
  const props = isObject(schema.properties) ? schema.properties : {}
  const required = Array.isArray(schema.required) ? schema.required.filter((k): k is string => typeof k === "string") : []
  const out: ArgProblem[] = required.filter((k) => k in props && !(k in args)).map((field) => ({ kind: "missing", field }))
  for (const [k, v] of Object.entries(args)) {
    const prop = props[k]
    if (prop === undefined) out.push({ kind: "unknown", field: k })
    else if (!refOf(v)) {
      const p = fieldProblem(k, isObject(prop) ? prop : {}, v)
      if (p) out.push(p)
    }
  }
  return out
}

/** The field a caret is on, said in a line: its type, whether it is required, and its description. */
export function fieldHint(schema: Schema, field: string): string | undefined {
  const prop = isObject(schema.properties) ? schema.properties[field] : undefined
  if (!isObject(prop)) return undefined
  const parts = [typeof prop.type === "string" ? prop.type : "any"]
  if (Array.isArray(schema.required) && schema.required.includes(field)) parts.push(t("flows.form.requiredShort"))
  if (typeof prop.description === "string") parts.push(prop.description)
  return parts.join(" · ")
}

/** The input of a write tool that takes a message: the one required text named like one (the contract's textFieldOf). */
export function textFieldOf(schema: Schema): string | undefined {
  const names = ["text", "content", "message", "body"]
  const props = isObject(schema.properties) ? schema.properties : {}
  const required = Array.isArray(schema.required) ? schema.required : []
  const hits = required.filter((f): f is string => typeof f === "string" && names.includes(f.toLowerCase()) && isObject(props[f]) && props[f].type === "string")
  return hits.length === 1 ? hits[0] : undefined
}

const LIST_VERBS: Record<string, number> = { list: 0, search: 1, get: 2 }

/** A tool name's words, camelCase split, lower case ("listChannels" → ["list", "channels"]). */
const wordsOf = (name: string): string[] => name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)

/**
 * The read tool of the same connector that lists what a field holds the id of ("channel_id" → "list_channels"), the
 * best first: a list, then a search, then a get (the contract's listToolFor).
 */
export function listToolFor(field: string, tools: ReadonlyArray<{ name: string; cls: string }>): string | undefined {
  const m = /^(.+?)[_-]?(?:id|Id|ID)$/.exec(field)
  if (!m) return undefined
  const thing = m[1]!.replace(/[_-]/g, "").toLowerCase()
  if (!thing) return undefined
  const forms = new Set([thing, `${thing}s`, `${thing}es`, thing.replace(/y$/, "ies")])
  let best: { name: string; rank: number } | undefined
  for (const tool of tools) {
    if (tool.cls !== "read") continue
    const words = wordsOf(tool.name)
    const verb = words.find((w) => w in LIST_VERBS)
    if (verb === undefined || !words.some((w) => forms.has(w))) continue
    const rank = LIST_VERBS[verb]!
    if (!best || rank < best.rank) best = { name: tool.name, rank }
  }
  return best?.name
}

/** How deep and how many: a step's output fields offered to the steps after (three levels, sixty at most). */
const PATH_DEPTH = 3
const PATHS_MAX = 60

function schemaPaths(s: unknown, prefix: string, depth: number, out: string[]): void {
  if (depth >= PATH_DEPTH || out.length >= PATHS_MAX || !isObject(s)) return
  if (s.type === "array" && s.items !== undefined) {
    out.push(`${prefix}0`)
    schemaPaths(s.items, `${prefix}0.`, depth + 1, out)
    return
  }
  if (isObject(s.properties)) {
    for (const [k, p] of Object.entries(s.properties)) {
      out.push(`${prefix}${k}`)
      schemaPaths(p, `${prefix}${k}.`, depth + 1, out)
    }
  }
}

/** The fields an output schema declares ("items.0.id": a list reads its first item). */
export function pathsFromSchema(schema: unknown): string[] {
  const out: string[] = []
  schemaPaths(schema, "", 0, out)
  return out.slice(0, PATHS_MAX)
}

function samplePaths(v: unknown, prefix: string, depth: number, out: string[]): void {
  if (depth >= PATH_DEPTH || out.length >= PATHS_MAX) return
  if (Array.isArray(v) && v.length > 0) {
    out.push(`${prefix}0`)
    samplePaths(v[0], `${prefix}0.`, depth + 1, out)
  } else if (isObject(v)) {
    for (const [k, x] of Object.entries(v)) {
      out.push(`${prefix}${k}`)
      samplePaths(x, `${prefix}${k}.`, depth + 1, out)
    }
  }
}

/** The fields a step's last test gave, read the same way. */
export function pathsFromSample(value: unknown): string[] {
  const out: string[] = []
  samplePaths(value, "", 0, out)
  return out.slice(0, PATHS_MAX)
}

// ---------- the JSON mode's caret ----------

/** Where the caret sits in a tool's arguments as JSON text: in a key, or in the value of a key, with what is typed so far. */
export type Spot = { kind: "key"; typed: string } | { kind: "value"; key: string; typed: string } | { kind: "outside" }
interface Completion { label: string; insert: string }

/** The caret's spot, and the keys the object has before the caret (each key whose colon comes before it). */
function scan(text: string, caret: number): { spot: Spot; keys: string[] } {
  const head = text.slice(0, caret)
  const keys: string[] = []
  let prev: string | undefined // the last character outside a string, which decides what a string is
  let pendingKey: string | undefined
  let keyOfValue: string | undefined
  let open: { isKey: boolean; typed: string } | undefined
  let escaped = false
  for (const c of head) {
    if (open) {
      if (escaped) { escaped = false; open.typed += c; continue }
      if (c === "\\") { escaped = true; open.typed += c; continue }
      if (c !== '"') { open.typed += c; continue }
      if (open.isKey) pendingKey = open.typed
      open = undefined
      prev = '"'
      continue
    }
    if (c === '"') open = { isKey: prev === undefined || prev === "{" || prev === ",", typed: "" }
    else if (c === ":") {
      keyOfValue = pendingKey
      pendingKey = undefined
      if (keyOfValue !== undefined) keys.push(keyOfValue)
      prev = ":"
    } else if (c === "{" || c === ",") {
      pendingKey = undefined
      keyOfValue = undefined
      prev = c
    } else if (!/\s/.test(c)) prev = c
  }
  let spot: Spot = { kind: "outside" }
  if (open?.isKey) spot = { kind: "key", typed: open.typed }
  else if (open && prev === ":" && keyOfValue !== undefined) spot = { kind: "value", key: keyOfValue, typed: open.typed }
  return { spot, keys }
}

export const spotAt = (text: string, caret: number): Spot => scan(text, caret).spot

/** What can be completed at the caret: in a key, the schema's fields the object doesn't use yet; in a value, its field's choices. */
export function completions(schema: Schema, text: string, caret: number): Completion[] {
  const props = isObject(schema.properties) ? schema.properties : {}
  const finish = (label: string, typed: string, closing: string): Completion => ({ label, insert: `${label.slice(Math.min(typed.length, label.length))}${closing}` })
  const { spot, keys } = scan(text, caret)
  if (spot.kind === "key") return Object.keys(props).filter((name) => name.startsWith(spot.typed) && !keys.includes(name)).map((name) => finish(name, spot.typed, '": '))
  if (spot.kind === "value") {
    const prop = props[spot.key]
    const choices = isObject(prop) && Array.isArray(prop.enum) ? prop.enum : []
    return choices.filter((c): c is string => typeof c === "string" && c.startsWith(spot.typed)).map((c) => finish(c, spot.typed, '"'))
  }
  return []
}
