// The colour picker of the editors (board, sheet, doc, table), built by composition from the parts every picker of the app shares
// (@zorel/ui swatch.tsx). With a `kind` it remembers what was used, which puts the document's last used colours first.
//
//   <ColorPicker kind="board" value={color} onChange={apply} nameOf={nameOf} cssOf={cssOf} labels={labels}>
//     <ColorPicker.Trigger />                                  // round swatch + chevron; opens the panel
//     <ColorPicker.Panel>                                       // a FloatingPanel under (or over) the trigger
//       <ColorPicker.Palette rows={[ids, tints]} />             // rows of swatches + the rainbow that opens Custom
//       <ColorPicker.Divider />
//       <ColorPicker.Section label="In this board" colors={used} />
//       <ColorPicker.Custom />                                  // shade, hue and a hex field (valid #rrggbb only)
//     </ColorPicker.Panel>
//   </ColorPicker>
//
// A value is whatever the caller stores (a palette id or "#rrggbb"); `cssOf` turns it into the colour drawn and `nameOf` into
// the tooltip and accessible name. Swatches are radios in rows (a radiogroup each); arrows move between them, Enter picks,
// Escape closes. Plain DOM + tokens, no editor knowledge.
import { FloatingPanel, HueSlider, MoreColors, Tooltip, colorKnobStyles, cx, inputStyles, moreColorsBackground, noColorStyles } from "@zorel/ui"
import { Ban, Check, ChevronDown, type ZIcon } from "@zorel/icons"
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react"
import { Button as AriaButton, ColorArea, ColorThumb, Focusable, parseColor, type Color } from "react-aria-components"
import { normalizeCustomColor, parseTyped } from "./hex"
import { pm } from "./messages"
import { moveFocus } from "./navigate"
import { byRecent, loadRecents, saveRecent } from "./recents"
import "./color-picker.css"

export const MIXED = "mixed"
export const NONE = "none"
/** Choices that are no colour of the document: nothing to remember. */
const NOT_COLORS: ReadonlySet<string> = new Set([MIXED, NONE, "auto"])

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
  /** The colours used lately, the last one first. */
  recents: readonly string[]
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
  /** The kind of editor whose used colours are remembered; none, nothing is. */
  readonly kind?: string
  readonly nameOf: (value: string) => string
  readonly cssOf: (value: string) => string
  readonly labels: PickerLabels
  readonly children: ReactNode
}

function Root({ value, onChange: apply, kind, nameOf, cssOf, labels, children }: ColorPickerProps) {
  const [open, setOpen] = useState(false)
  const [customOpen, setCustomOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const closedAt = useRef(0)
  const [recents, setRecents] = useState<readonly string[]>([])
  const onChange = (next: string) => {
    apply(next)
    if (kind && !NOT_COLORS.has(next)) setRecents(saveRecent(kind, next))
  }
  const ctx: Ctx = { value, onChange, recents, nameOf, cssOf, labels, open, setOpen: (next) => { if (next && kind) setRecents(loadRecents(kind)); if (!next) { closedAt.current = Date.now(); setCustomOpen(false) } setOpen(next) }, trigger, customOpen, setCustomOpen, closedAt }
  return <PickerContext.Provider value={ctx}>{children}</PickerContext.Provider>
}

const same = (a: string, b: string): boolean => (normalizeCustomColor(a) ?? a) === (normalizeCustomColor(b) ?? b)

const SWATCH = "inline-flex flex-none cursor-default items-center justify-center rounded-full bg-transparent p-0 outline-none transition-transform duration-(--dur-fast) ease-out hover:scale-110 active:scale-95 focus-visible:scale-110 motion-reduce:transition-none motion-reduce:hover:scale-100"
// `cpk-dot` is also a hook: the table editor's option editor recolours it (table.css).
const DOT = "cpk-dot inline-flex flex-none items-center justify-center rounded-full not-italic"
const DOT_PX = 24
/** A dark colour takes a white check, any other the canvas' near black. */
const isDark = (css: string) => {
  const hex = normalizeCustomColor(css)
  if (!hex) return false
  const n = Number.parseInt(hex.slice(1), 16)
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) < 110
}

/** The round drawn for a value: its colour, an empty one for `none`, a dashed one for a mixed selection. The chosen one has a check. */
export function Dot({ value, size = DOT_PX, checked = false }: { value: string; size?: number; checked?: boolean }) {
  const { cssOf } = usePicker()
  const box = { width: size, height: size }
  const icon = Math.round(size * 0.6)
  if (value === MIXED) return <i className={cx(DOT, "border-2 border-dashed border-fg-muted")} data-kind="mixed" style={box} aria-hidden />
  if (value === NONE) return <i className={cx(DOT, noColorStyles, checked && "text-fg")} data-kind="none" style={box} aria-hidden>{checked ? <Check size={icon} /> : <Ban size={icon} />}</i>
  const css = cssOf(value)
  return <i className={cx(DOT, "inset-ring-1 inset-ring-border-strong", isDark(css) ? "text-white" : "text-canvas")} style={{ ...box, background: css }} aria-hidden>{checked && <Check size={icon} />}</i>
}

function Rainbow() {
  return <i className={DOT} style={{ width: DOT_PX, height: DOT_PX, background: moreColorsBackground }} aria-hidden><MoreColors size={17} /></i>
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
          <Dot value={value} checked={checked} />
        </button>
      </Focusable>
    </Tooltip>
  )
}

function Row({ label, values, children }: { label: string; values: readonly string[]; children?: ReactNode }) {
  const c = usePicker()
  const pick = (value: string) => { c.setOpen(false); c.onChange(value) }
  return (
    <div role="radiogroup" aria-label={label} className="flex max-w-90 flex-wrap gap-1.5">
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

/** A colour of one's own: its shade, its hue and a hex field. It applies when a knob is let go or a valid hex is entered. */
function Custom({ always }: { always?: boolean }) {
  const c = usePicker()
  if (!c.customOpen && !always) return null
  return <CustomColor />
}

/** Every hue at full strength: what a document can hold is not fitted to the app's family, as an agent's colour is. */
const FULL_CIRCLE = "#f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00"
const START = "#5aa9f0"

function CustomColor() {
  const c = usePicker()
  const [color, setColor] = useState(() => parseColor(normalizeCustomColor(c.value) ?? normalizeCustomColor(c.cssOf(c.value)) ?? START).toFormat("hsb"))
  const [typed, setTyped] = useState<string>() // what is being written; none, the field shows the colour
  const [bad, setBad] = useState(false)
  const show = (next: Color) => { setColor(next); setTyped(undefined); setBad(false) }
  const apply = (next: Color) => { show(next); c.onChange(next.toString("hex").toLowerCase()) }
  // A grey has no hue to turn: moving the hue gives it some.
  const turned = (degree: number) => (color.getChannelValue("saturation") === 0 ? color.withChannelValue("saturation", 60) : color).withChannelValue("hue", degree)
  const commit = () => {
    if (typed === undefined) return
    const hex = parseTyped(typed)
    setBad(!hex)
    if (hex) apply(parseColor(hex).toFormat("hsb"))
  }
  const hex = color.toString("hex").toLowerCase()
  return (
    <div className="flex flex-col gap-3 pt-1">
      <ColorArea aria-label={pm("shade")} value={color} onChange={show} onChangeEnd={apply} colorSpace="hsb" xChannel="saturation" yChannel="brightness" className="h-32 w-full rounded-item">
        <ColorThumb className={colorKnobStyles} />
      </ColorArea>
      <HueSlider label={pm("hue")} value={Math.min(359, Math.round(color.getChannelValue("hue")))} thumb={`hsl(${color.getChannelValue("hue")} 100% 50%)`} circle={FULL_CIRCLE} onChange={(degree) => show(turned(degree))} onChangeEnd={(degree) => apply(turned(degree))} />
      <div className="flex items-center gap-2.5">
        <i className="size-(--control-h-sm) flex-none rounded-item inset-ring-1 inset-ring-border-strong" style={{ background: hex }} aria-hidden />
        <input className={cx(inputStyles(), "min-w-0 flex-1 font-mono text-body-sm")} data-bad={bad || undefined} aria-label={c.labels.hex} aria-invalid={bad} aria-describedby={bad ? "cpk-bad" : undefined} spellCheck={false} maxLength={7} value={typed ?? hex}
          // biome-ignore lint/a11y/noAutofocus: the hex field appears when the person opens Custom, so typing starts there.
          autoFocus
          onChange={(e) => { setTyped(e.target.value); setBad(false) }}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); commit() } else if (e.key !== "Escape") e.stopPropagation() }}
          onBlur={() => typed !== undefined && parseTyped(typed) && commit()} />
      </div>
      {bad && <span id="cpk-bad" role="alert" className="text-small text-danger">{c.labels.invalid}</span>}
    </div>
  )
}

const RECENT_SHOWN = 10

/** The usual panel body: the palette, the document's own colours with the last used first, the custom ones used in others, and one's own.
 *  `rainbow` false: the custom colour is open from the start. */
function StandardPanel({ rows, used, usedLabel, rainbow = true }: { rows: ReadonlyArray<readonly string[]>; used: readonly string[]; usedLabel: string; rainbow?: boolean }) {
  const { recents } = usePicker()
  const here = byRecent(used, recents)
  const elsewhere = recents.filter((c) => c.startsWith("#") && !used.includes(c) && !rows.some((row) => row.includes(c))).slice(0, RECENT_SHOWN)
  return (
    <Panel>
      <Palette label={pm("palette")} rows={rows} rainbow={rainbow} />
      {(here.length > 0 || elsewhere.length > 0) && <Divider />}
      <Section label={usedLabel} colors={here} />
      <Section label={pm("recent")} colors={elsewhere} />
      <Custom always={!rainbow} />
    </Panel>
  )
}

export const ColorPicker = Object.assign(Root, { Trigger, Panel, StandardPanel, Inline, Palette, Section, Divider, Custom })
