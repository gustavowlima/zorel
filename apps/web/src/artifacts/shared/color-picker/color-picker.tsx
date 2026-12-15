// A colour picker built by composition, shared by the board, and later the sheet and the doc editors:
//
//   <ColorPicker value={color} onChange={apply} nameOf={nameOf} cssOf={cssOf} labels={labels} onCustom={remember}>
//     <ColorPicker.Trigger />                                  // round swatch + chevron; opens the panel
//     <ColorPicker.Panel>                                       // a FloatingPanel under (or over) the trigger
//       <ColorPicker.Palette rows={[ids, tints]} />             // rows of swatches + the rainbow that opens Custom
//       <ColorPicker.Divider />
//       <ColorPicker.Section label="In this board" colors={used} />
//       <ColorPicker.Section label="Recent" colors={recents} />
//       <ColorPicker.Custom />                                  // hex field + native colour input (valid #rrggbb only)
//     </ColorPicker.Panel>
//   </ColorPicker>
//
// A value is whatever the caller stores (a palette id or "#rrggbb"); `cssOf` turns it into the colour drawn and `nameOf` into
// the tooltip and accessible name. Swatches are radios in rows (a radiogroup each); arrows move between them, Enter picks,
// Escape closes. Plain DOM + tokens, no editor knowledge.
import { FloatingPanel, Tooltip, cx } from "@zorel/ui"
import { ChevronDown, type ZIcon } from "@zorel/icons"
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react"
import { Button as AriaButton, Focusable } from "react-aria-components"
import { normalizeCustomColor, parseTyped } from "./hex"
import { pm } from "./messages"
import { moveFocus } from "./navigate"
import "./color-picker.css"

export const MIXED = "mixed"
export const NONE = "none"

export interface PickerLabels {
  /** Names the trigger and the panel. */
  readonly color: string
  readonly custom: string
  readonly hex: string
  readonly invalid: string
  readonly mixed: string
}

interface Ctx {
  value: string
  onChange: (value: string) => void
  onCustom: ((hex: string) => void) | undefined
  nameOf: (value: string) => string
  cssOf: (value: string) => string
  labels: PickerLabels
  open: boolean
  setOpen: (open: boolean) => void
  trigger: RefObject<HTMLButtonElement | null>
  customOpen: boolean
  setCustomOpen: (open: boolean) => void
  closedAt: RefObject<number>
}
const PickerContext = createContext<Ctx | null>(null)
const usePicker = (): Ctx => {
  const ctx = useContext(PickerContext)
  if (!ctx) throw new Error("ColorPicker parts go inside <ColorPicker>")
  return ctx
}

export interface ColorPickerProps {
  /** The current value; `MIXED` when a selection holds several (nothing is checked). */
  readonly value: string
  readonly onChange: (value: string) => void
  /** A custom colour was applied (the caller keeps it among the recents). */
  readonly onCustom?: (hex: string) => void
  readonly nameOf: (value: string) => string
  readonly cssOf: (value: string) => string
  readonly labels: PickerLabels
  readonly children: ReactNode
}

function Root({ value, onChange, onCustom, nameOf, cssOf, labels, children }: ColorPickerProps) {
  const [open, setOpen] = useState(false)
  const [customOpen, setCustomOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const closedAt = useRef(0)
  const ctx: Ctx = { value, onChange, onCustom, nameOf, cssOf, labels, open, setOpen: (next) => { if (!next) { closedAt.current = Date.now(); setCustomOpen(false) } setOpen(next) }, trigger, customOpen, setCustomOpen, closedAt }
  return <PickerContext.Provider value={ctx}>{children}</PickerContext.Provider>
}

const same = (a: string, b: string): boolean => (normalizeCustomColor(a) ?? a) === (normalizeCustomColor(b) ?? b)

/** The swatch drawn for a value: a checker for `none`, a dashed ring for a mixed selection. */
// A swatch: the ring sits outside the dot with a gap, so a checked one never changes size.
const SWATCH = "inline-flex flex-none cursor-pointer items-center justify-center rounded-full bg-transparent p-0 outline-none transition-[transform,box-shadow] duration-(--dur-fast) ease-out hover:scale-112 active:scale-96 data-[checked]:ring-2 data-[checked]:ring-accent data-[checked]:ring-offset-2 data-[checked]:ring-offset-float focus-visible:ring-2 focus-visible:ring-fg focus-visible:ring-offset-2 focus-visible:ring-offset-float motion-reduce:transition-none motion-reduce:hover:scale-100"

// `cpk-dot` is also a hook: the table editor's option editor recolours it (table.css).
const DOT = "cpk-dot block size-5.5 rounded-full"
const DOT_KIND = {
  plain: "inset-ring-1 inset-ring-border-strong",
  none: "inset-ring-1 inset-ring-border-strong bg-[repeating-conic-gradient(var(--color-text-muted)_0_25%,var(--color-bg-float)_0_50%)] bg-size-[--spacing(2)]",
  mixed: "border-2 border-dashed border-fg-muted"
} as const
/** The "more colours" swatch: every hue at once. These hues are the picture of "any colour", not the app's palette. */
const RAINBOW = "conic-gradient(#ff5a5a, #ffd24a, #5ae08a, #4ab8ff, #a06bff, #ff5ac8, #ff5a5a)"

export function Dot({ value, size }: { value: string; size?: number }) {
  const { cssOf } = usePicker()
  const style = size ? { width: size, height: size } : undefined
  const kind = value === NONE ? "none" : value === MIXED ? "mixed" : "plain"
  return <i className={cx(DOT, DOT_KIND[kind])} data-kind={kind === "plain" ? undefined : kind} style={{ ...style, ...(kind === "plain" ? { background: cssOf(value) } : {}) }} aria-hidden />
}

function Rainbow() {
  return <i className={DOT} style={{ background: RAINBOW }} aria-hidden />
}

/** `rainbow`: the trigger is the round rainbow swatch (no chevron), for a row of inline swatches that ends with "more colours". */
/** `icon`: a tool glyph with the current colour as a bar under it (two triggers side by side, text and fill), instead of the round swatch. */
function Trigger({ label, rainbow, icon: Icon }: { label?: string; rainbow?: boolean; icon?: ZIcon }) {
  const c = usePicker()
  const name = label ?? c.labels.color
  const toggle = () => (c.open ? c.setOpen(false) : Date.now() - c.closedAt.current > 250 && c.setOpen(true))
  return (
    <Tooltip text={name}>
      <AriaButton ref={c.trigger} className={cx("zr-tool", "cpk-trigger", rainbow && "cpk-trigger-bare")} aria-label={name} aria-haspopup="dialog" aria-expanded={c.open} preventFocusOnPress onPress={toggle}>
        {rainbow ? <Rainbow /> : Icon ? <span className="relative inline-flex"><Icon size={16} aria-hidden /><i className="absolute inset-x-0 -bottom-1 h-0.75 rounded-full data-[empty]:bg-border-strong!" data-empty={c.value === NONE || c.value === MIXED || undefined} style={{ background: c.cssOf(c.value) }} aria-hidden /></span> : <Dot value={c.value} size={18} />}
        {!rainbow && <ChevronDown size={12} aria-hidden className="text-fg-muted" />}
      </AriaButton>
    </Tooltip>
  )
}

const swatches = (panel: HTMLElement): HTMLElement[][] => [...panel.querySelectorAll<HTMLElement>("[role=radiogroup]")].map((g) => [...g.querySelectorAll<HTMLElement>("[data-swatch]")])

/** Arrow keys over the swatch rows inside `box`, and one tab stop for all of them: the checked swatch (else the first). */
function useSwatchNav(active: boolean) {
  const box = useRef<HTMLDivElement>(null)
  const rove = (to?: Element | null) => {
    const all = swatches(box.current!).flat()
    const stop = to ?? all.find((s) => s.getAttribute("aria-checked") === "true") ?? all[0]
    for (const s of all) s.tabIndex = s === stop ? 0 : -1
  }
  useLayoutEffect(() => { if (active && box.current) rove() })
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement) return
    const rows = swatches(box.current!)
    const row = rows.findIndex((r) => r.includes(e.target as HTMLElement))
    if (row < 0) return
    const next = moveFocus(rows.map((r) => r.length), { row, col: rows[row]!.indexOf(e.target as HTMLElement) }, e.key)
    if (!next) return
    e.preventDefault()
    rows[next.row]![next.col]?.focus()
  }
  const onFocus = (e: React.FocusEvent) => (e.target as HTMLElement).dataset.swatch !== undefined && rove(e.target as HTMLElement)
  return { box, onKeyDown, onFocus }
}

function Panel({ children, placement = "top" }: { children: ReactNode; placement?: "top" | "bottom" }) {
  const c = usePicker()
  const nav = useSwatchNav(c.open)
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the panel opens only; `nav` is a new object on every render.
  useEffect(() => { if (c.open) nav.box.current?.querySelector<HTMLElement>("[data-swatch][tabindex='0']")?.focus({ preventScroll: true }) }, [c.open])
  if (!c.open || !c.trigger.current) return null
  return (
    <FloatingPanel anchor={c.trigger.current} placement={placement} gap={8} onDismiss={() => c.setOpen(false)} restoreFocus className="min-w-0 p-3" role="dialog" aria-label={c.labels.color} onKeyDown={nav.onKeyDown} onFocus={nav.onFocus} onMouseDown={(e) => !(e.target instanceof HTMLInputElement) && e.preventDefault()}>
      <div ref={nav.box} className="flex flex-col gap-2.5">{children}</div>
    </FloatingPanel>
  )
}

/** Swatches drawn in place (a tool-options bar) with the same keys as the panel. */
function Inline({ children }: { children: ReactNode }) {
  const nav = useSwatchNav(true)
  // biome-ignore lint/a11y/noStaticElementInteractions: the handlers are delegated roving-focus keys for the swatch buttons inside; the container itself is not a control.
  return <div ref={nav.box} className="flex items-center gap-1.5" onKeyDown={nav.onKeyDown} onFocus={nav.onFocus}>{children}</div>
}

function Swatch({ value, onPick }: { value: string; onPick: () => void }) {
  const c = usePicker()
  const checked = same(c.value, value)
  return (
    <Tooltip text={c.nameOf(value)} delay={300}>
      <Focusable>
        {/* biome-ignore lint/a11y/useSemanticElements: a swatch is a styled button in a radiogroup with roving focus; a native radio input cannot draw the colour dot. */}
        <button type="button" role="radio" className={SWATCH} data-swatch="" data-checked={checked || undefined} aria-label={c.nameOf(value)} aria-checked={checked} onClick={onPick}>
          <Dot value={value} />
        </button>
      </Focusable>
    </Tooltip>
  )
}

function Row({ label, values, children }: { label: string; values: readonly string[]; children?: ReactNode }) {
  const c = usePicker()
  const pick = (value: string) => { c.setOpen(false); c.onChange(value) }
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-1.5">
      {values.map((v) => <Swatch key={v} value={v} onPick={() => pick(v)} />)}
      {children}
    </div>
  )
}

/** The palette: each row is a line of swatches; the last row ends with the rainbow that opens `Custom`. */
function Palette({ rows, label, rainbow = true }: { rows: ReadonlyArray<readonly string[]>; label: string; rainbow?: boolean }) {
  const c = usePicker()
  return (
    <div className="flex flex-col gap-1.5">
      {rows.map((values, i) => (
        <Row key={values.join()} label={label} values={values}>
          {rainbow && i === rows.length - 1 && (
            <Tooltip text={c.labels.custom} delay={300}>
              <Focusable>
                {/* biome-ignore lint/a11y/useSemanticElements lint/a11y/useAriaPropsSupportedByRole: the rainbow sits in the swatch radiogroup but also discloses the Custom row, so it keeps aria-expanded; a native radio cannot draw it. */}
                <button type="button" role="radio" className={SWATCH} data-swatch="" data-rainbow="" aria-label={c.labels.custom} aria-checked={false} aria-expanded={c.customOpen} onClick={() => c.setCustomOpen(!c.customOpen)}>
                  <Rainbow />
                </button>
              </Focusable>
            </Tooltip>
          )}
        </Row>
      ))}
    </div>
  )
}

/** A labelled row of colours (the ones used in the artifact, the person's recent ones). Draws nothing when empty. */
function Section({ label, colors }: { label: string; colors: readonly string[] }) {
  if (!colors.length) return null
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-small text-fg-muted">{label}</span>
      <Row label={label} values={colors} />
    </div>
  )
}

function Divider() {
  return <hr className="m-0 border-t border-border" />
}

/** The custom colour: a hex field and the browser's own colour input. Only a valid colour is applied. */
function Custom({ always }: { always?: boolean }) {
  const c = usePicker()
  const current = normalizeCustomColor(c.value) ?? "#ffffff"
  const [text, setText] = useState(current)
  const [bad, setBad] = useState(false)
  const native = useRef<HTMLInputElement>(null)
  const apply = (hex: string) => { c.onChange(hex); c.onCustom?.(hex) }
  const commit = (raw: string) => {
    const hex = parseTyped(raw)
    setBad(!hex)
    if (hex) { setText(hex); apply(hex) }
  }
  // The native input commits on its own `change` (when the browser's dialog closes), not on every drag of the hue.
  useEffect(() => {
    const el = native.current
    if (!el) return
    const done = () => commit(el.value)
    el.addEventListener("change", done)
    return () => el.removeEventListener("change", done)
  })
  if (!c.customOpen && !always) return null
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input ref={native} type="color" className="size-8 cursor-pointer rounded-inset border-0 bg-transparent p-0" aria-label={c.labels.custom} value={parseTyped(text) ?? current} onChange={(e) => setText(e.target.value)} />
      <input className="h-8 w-24 rounded-inset border border-transparent bg-hover px-2.5 text-small text-fg tabular-nums outline-none [font:inherit] focus-visible:border-accent data-[bad]:border-danger" data-bad={bad || undefined} aria-label={c.labels.hex} aria-invalid={bad} aria-describedby={bad ? "cpk-bad" : undefined} spellCheck={false} maxLength={7} value={text}
        // biome-ignore lint/a11y/noAutofocus: the hex field appears when the person opens Custom, so typing starts there.
        autoFocus
        onChange={(e) => { setText(e.target.value); setBad(false) }}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); commit(text) } else if (e.key !== "Escape") e.stopPropagation() }}
        onBlur={() => parseTyped(text) && !same(text, c.value) && commit(text)} />
      {bad && <span id="cpk-bad" role="alert" className="basis-full text-small text-danger">{c.labels.invalid}</span>}
    </div>
  )
}

/** The usual panel body: the palette, the colours already used in the document, the person's recents and a custom hex. */
function StandardPanel({ rows, used, recents, usedLabel }: { rows: ReadonlyArray<readonly string[]>; used: readonly string[]; recents: readonly string[]; usedLabel: string }) {
  return (
    <Panel>
      <Palette label={pm("palette")} rows={rows} />
      {(used.length > 0 || recents.length > 0) && <Divider />}
      <Section label={usedLabel} colors={used} />
      <Section label={pm("recent")} colors={recents} />
      <Custom />
    </Panel>
  )
}

export const ColorPicker = Object.assign(Root, { Trigger, Panel, StandardPanel, Inline, Palette, Section, Divider, Custom })
