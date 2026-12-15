// A tool's inputs as a form drawn from the tool's own description (any input can take what an earlier step gave), or as
// JSON checked by the same rules (apps/desktop fields.rs args_form, arg_field, args_as_json).
import { Button, Field, Segmented, Select, Switch } from "@zorel/ui"
import { t } from "@zorel/i18n"
import { Link, Unlink } from "@zorel/icons"
import { useEffect, useRef, useState } from "react"
import { engine } from "../../../engine"
import { title } from "./kinds"
import { refOf, type Node } from "./model"
import { argProblems, completions, fieldHint, fieldProblemOf, listToolFor, pathsFromSample, pathsFromSchema, problemText, said, spotAt, type ArgProblem } from "./rules"
import { Heading, Problem, Stack } from "../parts"
import { Hint } from "./tool-picker"
import type { FlowEditorState, Tested } from "./use-flow-editor"

type Prop = Record<string, unknown>
type Kind = "text" | "number" | "toggle" | "choice" | "list" | "json"

/** The inputs a tool's description declares, as the form reads them. */
function inputKind(prop: Prop): Kind {
  if (prop.enum !== undefined) return "choice"
  const items = (prop.items ?? {}) as Prop
  if (prop.type === undefined || prop.type === "string") return "text"
  if (prop.type === "number" || prop.type === "integer") return "number"
  if (prop.type === "boolean") return "toggle"
  if (prop.type === "array" && ["string", "number", "integer"].includes(items.type as string)) return "list"
  return "json"
}

const plainText = (v: unknown): string => (typeof v === "string" ? v : v === undefined || v === null ? "" : JSON.stringify(v))

/** What was typed, in the input's type (undefined when empty or not one). */
export function typed(raw: string, kind: Kind, item?: string): unknown {
  const s = raw.trim()
  if (s === "") return undefined
  switch (kind) {
    case "number": { const n = Number(s); return Number.isFinite(n) ? n : undefined }
    case "list": { const parts = s.split(",").map((p) => p.trim()).filter(Boolean); const out = item === "string" ? parts : parts.map(Number); return out.some((x) => typeof x === "number" && !Number.isFinite(x)) ? undefined : out }
    case "json": try { return JSON.parse(s) } catch { return undefined }
    default: return raw
  }
}

interface ArgsProps {
  ed: FlowEditorState
  /** A key that keeps this form's local inputs apart from the other forms. */
  id: string
  serverId: string
  tool: string
  args: Record<string, unknown>
  onArgs: (next: Record<string, unknown>) => void
  sources: Node[]
  /** The input that takes the result itself (a destination's text field): not one of the inputs set here. */
  omit?: string
}

export function ArgsForm(p: ArgsProps) {
  const { ed, serverId, tool, omit = "" } = p
  const catalog = ed.catalogs[serverId]
  if (catalog?.kind !== "ready") return null
  const found = catalog.tools.find((x) => x.name === tool)
  if (!found) return <Hint>{t("flows.panel.toolGone", { tool })}</Hint>
  const schema = JSON.parse(JSON.stringify(found.inputSchema)) as { properties?: Record<string, Prop>; required?: string[] }
  const props = Object.entries(schema.properties ?? {}).filter(([k]) => k !== omit)
  if (props.length === 0) return <Hint>{t("flows.form.noInputs")}</Hint>
  const required = schema.required ?? []
  if (omit && schema.properties) delete schema.properties[omit]
  return (
    <Stack>
      <div className="flex items-center justify-between gap-3">
        <Heading as="h4" className="mb-0">{t("flows.form.args")}</Heading>
        <Segmented label={t("flows.form.mode")} options={[{ id: "form", label: t("flows.form.asForm") }, { id: "json", label: "JSON" }]} value={ed.argsJson ? "json" : "form"} onChange={(m) => ed.setArgsJson(m === "json")} />
      </div>
      {ed.argsJson ? (
        <ArgsJson key={p.id} {...p} schema={schema} />
      ) : (
        props.map(([name, prop]) => <ArgField key={`${p.id}:${name}`} {...p} name={name} prop={prop} required={required.includes(name)} />)
      )}
    </Stack>
  )
}

function ArgsJson({ args, onArgs, schema, omit = "", id }: ArgsProps & { schema: Record<string, unknown> }) {
  const shown = { ...args }
  delete shown[omit]
  const [raw, setRaw] = useState(() => JSON.stringify(shown, null, 2))
  const [caret, setCaret] = useState(0)
  const area = useRef<HTMLTextAreaElement>(null)
  let parsed: unknown
  let broken = false
  try { parsed = JSON.parse(raw) } catch { broken = true }
  const problems: ArgProblem[] = broken ? [] : argProblems(schema, parsed)
  const spot = spotAt(raw, caret)
  const options = completions(schema, raw, caret)
  const hintField = spot.kind === "key" ? spot.typed : spot.kind === "value" ? spot.key : undefined
  const hint = hintField ? fieldHint(schema, hintField) : undefined
  const commit = (text: string) => {
    setRaw(text)
    try {
      const v = JSON.parse(text) as unknown
      if (v && typeof v === "object" && !Array.isArray(v)) onArgs({ ...(v as Record<string, unknown>), ...(omit && args[omit] !== undefined ? { [omit]: args[omit] } : {}) })
    } catch { /* not an object yet: only the message under it changes */ }
  }
  return (
    <Stack>
      <label className="zr-field">
        <span className="zr-field-label">{t("flows.form.json")}</span>
        <textarea
          ref={area}
          id={`${id}-json`}
          className="zr-input zr-textarea font-[family-name:ui-monospace,monospace]"
          value={raw}
          spellCheck={false}
          aria-invalid={broken || problems.length > 0}
          onChange={(e) => { commit(e.target.value); setCaret(e.target.selectionStart) }}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
          onKeyUp={(e) => setCaret(e.currentTarget.selectionStart)}
        />
        <span className="zr-field-hint">{t("flows.form.jsonHint")}</span>
      </label>
      {hint && <Hint>{hint}</Hint>}
      {options.length > 0 && (
        // biome-ignore lint/a11y/useSemanticElements: a fieldset would add its own border and legend layout to a row of buttons; role=group names the row
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t("flows.form.json")}>
          {options.map((o) => (
            <Button key={o.label} variant="secondary" size="sm" onPress={() => {
              const at = area.current?.selectionStart ?? raw.length
              commit(raw.slice(0, at) + o.insert + raw.slice(at))
            }}>{o.label}</Button>
          ))}
        </div>
      )}
      {broken ? <Problem>{t("flows.form.badJson")}</Problem> : problems.map((pr, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: problems are plain values that may repeat; the list is rebuilt on every edit
        <Problem key={i}>{problemText(pr)}</Problem>
      ))}
    </Stack>
  )
}

function ArgField({ ed, id, serverId, args, onArgs, sources, name, prop, required }: ArgsProps & { name: string; prop: Prop; required: boolean }) {
  const value = args[name]
  const reference = refOf(value)
  const kind = inputKind(prop)
  const set = (v: unknown) => { const next = { ...args }; if (v === undefined) delete next[name]; else next[name] = v; onArgs(next) }
  const label = (typeof prop.title === "string" ? prop.title : name) + (required ? " *" : "")
  const catalog = ed.catalogs[serverId]
  const lister = kind === "text" && catalog?.kind === "ready" ? listToolFor(name, catalog.tools) : undefined
  // A number typed but not yet a number: kept as typed, flagged.
  const [raw, setRaw] = useState(() => plainText(value))
  const unread = kind === "number" && raw.trim() !== "" && value === undefined
  const problem: ArgProblem | undefined = unread ? { kind: "wrongType", field: name, type: String(prop.type ?? "number") } : fieldProblemOf(name, prop, required, value)
  const linked = reference !== undefined
  const link = sources.length > 0 && (
    <Button variant="ghost" size="sm" className="zr-icon-button" aria-label={linked ? t("flows.form.typeValue") : t("flows.form.fromStep")} onPress={() => set(linked ? undefined : { $from: sources.at(-1)!.id })}>
      {linked ? <Unlink size={16} aria-hidden /> : <Link size={16} aria-hidden />}
    </Button>
  )
  let control: React.ReactNode
  if (reference) {
    const source = sources.find((s) => s.id === reference.from)
    control = (
      <Stack>
        <Select label={t("flows.form.fromStep")} options={sources.map((s) => ({ id: s.id, label: title(s) }))} value={reference.from} onChange={(v) => set({ $from: v })} />
        {source && (source.kind === "trigger" || source.kind === "tool") && <PathPick ed={ed} source={source} serverId={serverId} path={reference.path} onPath={(path) => set({ $from: reference.from, ...(path ? { path } : {}) })} test={ed.tests[source.id]} />}
      </Stack>
    )
  } else if (lister) {
    control = <ByName ed={ed} serverId={serverId} tool={lister} label={label} value={plainText(value)} onValue={(v) => set(v === "" ? undefined : v)} />
  } else if (kind === "toggle") {
    control = <Switch isSelected={value === true} onChange={(on) => set(on)}>{label}</Switch>
  } else if (kind === "choice") {
    const choices = (prop.enum as unknown[]).map((c) => ({ id: String(c), label: String(c) }))
    control = <Select label={label} options={choices} value={value === undefined ? null : String(value)} placeholder={t("flows.form.unset")} onChange={(v) => set((prop.enum as unknown[]).find((c) => String(c) === v))} />
  } else {
    control = (
      <Field
        label={label}
        value={kind === "number" ? raw : plainText(kind === "list" && Array.isArray(value) ? value.join(", ") : value)}
        description={kind === "list" ? t("flows.form.listHint") : undefined}
        multiline={kind === "json"}
        onChange={(v) => {
          if (kind === "number") setRaw(v)
          set(kind === "text" ? (v === "" ? undefined : v) : typed(v, kind, ((prop.items ?? {}) as Prop).type as string))
        }}
      />
    )
  }
  return (
    <div className="flex flex-col gap-1.5" data-arg={`${id}:${name}`}>
      {(linked || lister || kind === "toggle" || kind === "choice") && <div className="flex items-center justify-between gap-3"><span className="text-fg-muted">{label}</span>{link}</div>}
      {!(linked || lister || kind === "toggle" || kind === "choice") && link && <div className="flex justify-end">{link}</div>}
      {control}
      {problem && <Problem className="text-small">{said(problem)}</Problem>}
      {typeof prop.description === "string" && <Hint>{prop.description.slice(0, 200)}</Hint>}
    </div>
  )
}

/** The fields of a step's output a later step can read: from its schema, or its last test. */
function PathPick({ ed, source, serverId, path, onPath, test }: { ed: FlowEditorState; source: Node; serverId: string; path: string | undefined; onPath: (p: string) => void; test: Tested | undefined }) {
  const catalog = ed.catalogs[serverId]
  const out = source.kind === "tool" && catalog?.kind === "ready" ? catalog.tools.find((x) => x.name === source.config.tool)?.outputSchema : undefined
  let sample: unknown
  if (test?.kind === "step") { try { sample = JSON.parse(test.output) } catch { sample = undefined } }
  const suggestions = [...new Set([...pathsFromSchema(out), ...pathsFromSample(sample)])]
  const list = `paths-${source.id}`
  return (
    <>
      <Field label={t("flows.form.path")} value={path ?? ""} placeholder={t("flows.form.pathHint")} onChange={onPath} />
      <datalist id={list}>{suggestions.map((s) => <option key={s} value={s} />)}</datalist>
      {suggestions.length > 0 && (
        // biome-ignore lint/a11y/useSemanticElements: a fieldset would add its own border and legend layout to a row of buttons; role=group names the row
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t("flows.form.path")}>
          {suggestions.slice(0, 12).map((s) => <Button key={s} variant={s === path ? "primary" : "secondary"} size="sm" onPress={() => onPath(s)}>{s}</Button>)}
        </div>
      )}
    </>
  )
}

/** An id picked by name: what the connector's list tool gives; when it can't, the id typed. */
function ByName({ ed, serverId, tool, label, value, onValue }: { ed: FlowEditorState; serverId: string; tool: string; label: string; value: string; onValue: (v: string) => void }) {
  const [options, setOptions] = useState<{ kind: "loading" } | { kind: "failed" } | { kind: "ready"; list: Array<{ id: string; label: string }> }>({ kind: "loading" })
  useEffect(() => {
    let live = true
    engine.routines.options(serverId, tool).then((o) => live && setOptions({ kind: "ready", list: o.map((x) => ({ id: x.id, label: x.label })) }), () => live && setOptions({ kind: "failed" }))
    return () => { live = false }
  }, [serverId, tool])
  void ed
  if (options.kind === "ready" && options.list.length > 0) {
    const list = options.list.some((o) => o.id === value) || value === "" ? options.list : [{ id: value, label: value }, ...options.list]
    return <Select label={label} options={list} value={value || null} placeholder={t("flows.form.pick")} onChange={onValue} />
  }
  return <Field label={label} value={value} onChange={onValue} description={options.kind === "loading" ? t("common.loading") : t("flows.form.pickFailed")} />
}

