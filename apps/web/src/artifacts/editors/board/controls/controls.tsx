// The controls of the selection bar and the tool-options bar, one component per control id, found in the VIEWS table. They know a
// `ControlHost` (what to read, what to write) and nothing about the controller. Dropdowns come from the MENUS table: a control is
// data (label, icon, sections of values); a new value of a style enum shows up by adding its message.
import { type ElementType, FONT_STACKS, SHAPE_KINDS, type ShapeKind, STYLE_ENUMS } from "@zorel/board-core"
import { ToolButton } from "@zorel/ui"
import {
  AlignCenter,
  AlignObjectsMiddle,
  AlignObjectsCenter,
  AlignObjectsBottom,
  AlignObjectsRight,
  DistributeH,
  AlignLeft,
  AlignRight,
  AlignObjectsTop,
  AlignObjectsLeft,
  DistributeV,
  ArrowRight,
  Bold,
  CornerDownRight,
  ExternalLink,
  Group,
  Link,
  Lock,
  Unlock,
  CommentIcon,
  Minus,
  PaintBucket,
  Refresh,
  Curve,
  Rectangle,
  CornerRadius,
  Unlink,
  Ungroup,
  Person,
  type ZIcon
} from "@zorel/icons"
import { type ReactNode, useState } from "react"
import { ColorPicker, loadRecents, NONE, saveRecent } from "../../../shared/color-picker"
import { DockMenu } from "../../../shared/dock-menu"
import type { DockRow } from "../../../shared/dock-types"
import { m } from "../messages"
import { cssOf, nameOf, paletteRows, roleOf, TINTS } from "./colors"
import { type ControlHost, MIXED as MIXED_VALUE } from "./host"
import { headIcon, ROUTE_ICONS } from "./connector-icons"
import { ShapePicker } from "./shape-picker"
import { TextSizeView } from "./text-size"
import { shapeIcon } from "./shape-icons"

export type MenuControlId = "shape" | "font" | "textWeight" | "align" | "noteSize" | "route" | "startHead" | "endHead" | "lockMode" | "fill" | "line" | "weight" | "arrange"
export type ControlId = MenuControlId | "color" | "textColor" | "textSize" | "bold" | "corner" | "lock" | "group" | "kinds" | "swatches" | "author" | "openSource" | "copyEmbedLink" | "refreshEmbed" | "unlink" | "comment"

type Msg = Parameters<typeof m>[0]
const msg = (key: string): string => m(key as Msg)

interface Section {
  readonly field: string
  readonly heading?: Msg
  readonly values: (type: ElementType | "mixed") => readonly string[]
  /** The message of a value; default `opt:<field>:<value>`. */
  readonly label?: (value: string) => string
  readonly icon?: (value: string) => ZIcon | undefined
  /** The value stored for a picked value (the lock menu stores "none" as no lock). */
  readonly write?: (value: string) => unknown
}
interface MenuSpec {
  readonly label: Msg
  readonly icon?: ZIcon
  /** The icon that follows the current value, when there is one. */
  readonly iconOf?: (host: ControlHost) => ZIcon
  /** Text beside the icon (the current text size). */
  readonly text?: (host: ControlHost) => string
  readonly sections: readonly Section[]
}

const same = <T,>(table: Readonly<Record<string, T>>, fallback: T) => (key: unknown): T => table[String(key)] ?? fallback
const ALIGN_ICON = same<ZIcon>({ left: AlignLeft, center: AlignCenter, right: AlignRight }, AlignLeft)
const ROUTE_ICON = same<ZIcon>(ROUTE_ICONS, ROUTE_ICONS.straight!)
const LAYOUT_ICON: Readonly<Record<string, ZIcon>> = { "align-left": AlignObjectsLeft, "align-center": AlignObjectsCenter, "align-right": AlignObjectsRight, "align-top": AlignObjectsTop, "align-middle": AlignObjectsMiddle, "align-bottom": AlignObjectsBottom, "distribute-h": DistributeH, "distribute-v": DistributeV }
/** The text beside a menu icon: the label of the field's current value, "–" for a mixed selection. */
const valueText = (field: string) => (h: ControlHost): string => (h.get(field) === MIXED_VALUE ? "–" : msg(`opt:${field}:${String(h.get(field))}`))
const HEAD_LABEL = (v: string): string => msg(`opt:head:${v}`)
const ENUM = <F extends keyof typeof STYLE_ENUMS>(f: F) => () => STYLE_ENUMS[f] as readonly string[]
const ARROW_STYLES = ["solid", "dashed", "dotted"]
/** The lock menu: unlocked first, then the two modes (a frame may lock only itself). */
const LOCK_VALUES = ["none", "background", "all"]

export const SHAPE_TOOLBAR = SHAPE_KINDS.slice(0, 5)
export const SHAPE_MORE = SHAPE_KINDS.slice(5)

export const MENUS: Readonly<Record<MenuControlId, MenuSpec>> = {
  shape: { label: "barShape", icon: Rectangle, iconOf: (h: ControlHost) => shapeIcon(h.get("shape") as ShapeKind), sections: [{ field: "shape", values: () => SHAPE_KINDS, icon: (v) => shapeIcon(v as ShapeKind) }] },
  font: { label: "barFont", text: valueText("font"), sections: [{ field: "font", values: ENUM("font") }] },
  textWeight: { label: "barTextWeight", text: valueText("weight"), sections: [{ field: "weight", values: ENUM("weight") }] },
  align: { label: "barAlign", icon: AlignLeft, iconOf: (h: ControlHost) => ALIGN_ICON(h.get("textAlign")), sections: [{ field: "textAlign", values: ENUM("textAlign"), icon: ALIGN_ICON }] },
  noteSize: { label: "barNoteSize", icon: Rectangle, sections: [{ field: "noteSize", values: ENUM("noteSize") }] },
  route: { label: "barRoute", icon: Minus, iconOf: (h: ControlHost) => ROUTE_ICON(h.get("route")), sections: [{ field: "route", values: ENUM("route"), icon: ROUTE_ICON }] },
  startHead: { label: "barStartHead", icon: ArrowRight, iconOf: (h: ControlHost) => headIcon(String(h.get("startHead")), false), sections: [{ field: "startHead", values: ENUM("startHead"), label: HEAD_LABEL, icon: (v) => headIcon(v, false) }] },
  endHead: { label: "barEndHead", icon: ArrowRight, iconOf: (h: ControlHost) => headIcon(String(h.get("endHead")), true), sections: [{ field: "endHead", values: ENUM("endHead"), label: HEAD_LABEL, icon: (v) => headIcon(v, true) }] },
  lockMode: { label: "barLock", icon: Unlock, iconOf: (h: ControlHost) => (h.get("locked") === "none" ? Unlock : Lock), sections: [{ field: "locked", values: () => LOCK_VALUES, write: (v) => (v === "none" ? undefined : v) }] },
  fill: { label: "barFill", icon: PaintBucket, sections: [{ field: "fill", values: ENUM("fill") }] },
  weight: { label: "barWeight", icon: Minus, sections: [{ field: "strokeWidth", values: ENUM("strokeWidth") }] },
  line: { label: "barLine", icon: Minus, sections: [{ field: "strokeWidth", heading: "barWeight", values: ENUM("strokeWidth") }, { field: "strokeStyle", heading: "barStyle", values: (t) => (t === "arrow" ? ARROW_STYLES : STYLE_ENUMS.strokeStyle) }] },
  arrange: { label: "barArrange", icon: AlignObjectsLeft, sections: [{ field: "layout", values: () => Object.keys(LAYOUT_ICON), icon: (v) => LAYOUT_ICON[v] }] }
}
const rowsOf = (spec: MenuSpec, host: ControlHost): DockRow[] =>
  spec.sections.flatMap((sec, i): DockRow[] => {
    const values = sec.values(host.type)
    const current = host.get(sec.field)
    const rows = values.map((v): DockRow => {
      const icon = sec.icon?.(v)
      return {
        type: "row", id: `${sec.field}:${v}`, label: sec.label ? sec.label(v) : msg(sec.field === "layout" ? `opt:layout:${v}` : `opt:${sec.field}:${v}`), ...(icon ? { icon } : {}),
        ...(sec.field === "font" ? { labelFont: v === "sans" ? "inherit" : FONT_STACKS[v as keyof typeof FONT_STACKS] } : {}),
        checked: current === v,
        onPress: () => (sec.field === "layout" ? host.arrange?.(v) : host.set({ [sec.field]: sec.write ? sec.write(v) : v }))
      }
    })
    return [...(i > 0 ? [{ type: "separator" } as DockRow] : []), ...(sec.heading ? [{ type: "section", label: m(sec.heading) } as DockRow] : []), ...rows]
  })

function MenuView({ id, host }: { id: MenuControlId; host: ControlHost }) {
  const spec = MENUS[id]
  const icon = spec.iconOf ? spec.iconOf(host) : spec.icon
  const text = spec.text?.(host)
  return <DockMenu label={m(spec.label)} {...(icon ? { icon } : {})} {...(text ? { text } : {})} rows={rowsOf(spec, host)} />
}

// ---- colour

const NONE_TYPES: ReadonlySet<string> = new Set(["rect", "ellipse", "diamond"])
const KIND = "board"

/** The panel under a colour trigger: palette and tints, then what this board uses and what the person used lately, then a custom colour. */
export function ColorPanel({ palette = true, none = false, auto = false, used, recents }: { palette?: boolean; none?: boolean; auto?: boolean; used: readonly string[]; recents: readonly string[] }) {
  const hasMore = used.length > 0 || recents.length > 0
  return (
    <ColorPicker.Panel>
      <ColorPicker.Palette label={m("pickerPalette")} rows={palette ? paletteRows(none, auto) : [TINTS.map(([, hex]) => hex)]} rainbow={palette} />
      {hasMore && <ColorPicker.Divider />}
      <ColorPicker.Section label={m("pickerUsed")} colors={used} />
      <ColorPicker.Section label={m("pickerRecent")} colors={recents} />
      <ColorPicker.Custom always={!palette} />
    </ColorPicker.Panel>
  )
}

const labels = { color: "pickerColor", custom: "pickerCustom", hex: "pickerHex", invalid: "pickerInvalid", mixed: "pickerMixed" } as const
export const pickerLabels = () => ({ color: m(labels.color), custom: m(labels.custom), hex: m(labels.hex), invalid: m(labels.invalid), mixed: m(labels.mixed) })

/** The recents of this kind and the setter that remembers a custom colour (the list comes back at once). */
export const useRecents = (): [string[], (hex: string) => void] => {
  const [list, setList] = useState(() => loadRecents(KIND))
  return [list, (hex) => setList(saveRecent(KIND, hex))]
}

/** Free text has no fill to be read on: its colour is the text colour. Every other element keeps `textColor`, with "auto" (readable on the fill). */
const textField = (host: ControlHost): "color" | "textColor" => (host.type === "text" ? "color" : "textColor")
const TEXT_AUTO = "auto"
const textCss = (value: string): string => (value === TEXT_AUTO ? cssOf("line")("default") : cssOf("line")(value))
const textName = (value: string): string => (value === TEXT_AUTO ? m("textAuto") : nameOf(value))

/** The text colour: the same picker, palette, "used here" and recents; the first swatch is "auto" unless the colour is the element's own. */
function TextColorView({ host }: { host: ControlHost }) {
  const [recents, remember] = useRecents()
  const field = textField(host)
  return (
    <ColorPicker value={String(host.get(field))} onChange={(v) => host.set({ [field]: v })} onCustom={remember} nameOf={textName} cssOf={textCss} labels={{ ...pickerLabels(), color: m("barTextColor") }}>
      <ColorPicker.Trigger />
      <ColorPanel auto={field === "textColor"} used={host.used} recents={recents} />
    </ColorPicker>
  )
}

/** The value a colour control shows: "none" for a shape without fill, else the colour. */
const colorValue = (host: ControlHost): string => (NONE_TYPES.has(host.type) && host.get("fill") === "none" ? NONE : String(host.get("color")))
/** What picking a colour writes: a colour on a shape without fill brings the fill back; "none" clears it. */
export const colorPatch = (host: ControlHost, value: string) => {
  if (value === NONE) return { fill: "none" as const }
  return NONE_TYPES.has(host.type) && host.get("fill") === "none" ? { color: value, fill: "solid" as const } : { color: value }
}

function ColorView({ host }: { host: ControlHost }) {
  const [recents, remember] = useRecents()
  return (
    <ColorPicker value={colorValue(host)} onChange={(v) => host.set(colorPatch(host, v))} onCustom={remember} nameOf={nameOf} cssOf={cssOf(roleOf(host.type))} labels={pickerLabels()}>
      <ColorPicker.Trigger />
      <ColorPanel none={NONE_TYPES.has(host.type)} used={host.used} recents={recents} />
    </ColorPicker>
  )
}

/** Round swatches in a row (the tool-options bar): the palette ids, "no fill" when the tool has one, then the rainbow that opens the rest. */
function SwatchesView({ host }: { host: ControlHost }) {
  const [recents, remember] = useRecents()
  const none = NONE_TYPES.has(host.type)
  return (
    <ColorPicker value={colorValue(host)} onChange={(v) => host.set(colorPatch(host, v))} onCustom={remember} nameOf={nameOf} cssOf={cssOf(roleOf(host.type))} labels={pickerLabels()}>
      <ColorPicker.Inline>
        <ColorPicker.Palette label={m("pickerPalette")} rows={[paletteRows(none)[0]!]} rainbow={false} />
        <ColorPicker.Trigger rainbow label={m("pickerCustom")} />
      </ColorPicker.Inline>
      <ColorPanel palette={false} used={host.used} recents={recents} />
    </ColorPicker>
  )
}

// ---- toggles and the shape kinds

function Toggle({ label, icon, pressed, onPress }: { label: string; icon: ZIcon; pressed: boolean; onPress: () => void }) {
  return <ToolButton label={label} icon={icon} pressed={pressed} onPress={onPress} />
}

export type View = (props: { host: ControlHost }) => ReactNode
const menu = (id: MenuControlId): View => ({ host }) => <MenuView id={id} host={host} />

export const VIEWS: Readonly<Record<ControlId, View>> = {
  shape: ({ host }) => <ShapePicker host={host} />, font: menu("font"), textWeight: menu("textWeight"), align: menu("align"), noteSize: menu("noteSize"), route: menu("route"), startHead: menu("startHead"), endHead: menu("endHead"),
  lockMode: menu("lockMode"), fill: menu("fill"), line: menu("line"), weight: menu("weight"), arrange: menu("arrange"),
  color: ColorView, textColor: TextColorView, textSize: TextSizeView, swatches: SwatchesView, kinds: ({ host }) => <ShapePicker host={host} />,
  bold: ({ host }) => <Toggle label={m("barBold")} icon={Bold} pressed={host.get("weight") === "bold"} onPress={() => host.set({ weight: host.get("weight") === "bold" ? "regular" : "bold" })} />,
  corner: ({ host }) => <Toggle label={m("barCorner")} icon={CornerRadius} pressed={host.get("corner") === "rounded"} onPress={() => host.set({ corner: host.get("corner") === "rounded" ? "sharp" : "rounded" })} />,
  lock: ({ host }) => <Toggle label={m(host.get("locked") === "all" ? "unlock" : "lock")} icon={host.get("locked") === "all" ? Lock : Unlock} pressed={host.get("locked") === "all"} onPress={() => host.set({ locked: host.get("locked") === "all" ? undefined : "all" })} />,
  author: ({ host }) => <Toggle label={m("barAuthor")} icon={Person} pressed={host.get("author") === true} onPress={() => host.toggleAuthor?.()} />,
  comment: ({ host }) => (host.comment ? <ToolButton label={m("commentOn")} icon={CommentIcon} onPress={host.comment} /> : null),
  openSource: ({ host }) => (host.embed ? <ToolButton label={m("embedOpen")} icon={ExternalLink} onPress={host.embed.open} /> : null),
  copyEmbedLink: ({ host }) => (host.embed ? <ToolButton label={m("embedCopyLink")} icon={Link} onPress={host.embed.copyLink} /> : null),
  refreshEmbed: ({ host }) => (host.embed ? <ToolButton label={m("embedRefresh")} icon={Refresh} onPress={host.embed.refresh} /> : null),
  unlink: ({ host }) => (host.embed ? <ToolButton label={m("embedUnlink")} icon={Unlink} onPress={host.embed.unlink} /> : null),
  group: ({ host }) => (host.group ? <Toggle label={m(host.group.on ? "barUngroup" : "barGroup")} icon={host.group.on ? Ungroup : Group} pressed={host.group.on} onPress={host.group.toggle} /> : null)
}
