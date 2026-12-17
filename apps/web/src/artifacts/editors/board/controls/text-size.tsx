// The text size control: a dock menu whose panel is a number field (type a size, Enter) over the preset sizes, plus "Auto"
// (shrink to fit) where the element has it. Writes `fontPx`; "Auto" clears it and sets the `auto` token.
import { FONT_PX, FONT_PX_MAX, FONT_PX_MIN, FONT_PX_PRESETS } from "@zorel/board-core"
import { MenuList, MenuRow } from "@zorel/ui"
import { useRef } from "react"
import { DockMenu } from "../../../shared/dock-menu"
import { m } from "../messages"
import { type ControlHost, MIXED } from "./host"

/** Types whose text can shrink to fit its box. */
const FIT_TYPES: ReadonlySet<string> = new Set(["note", "rect"])

/** The size a selection shows: a px number, "auto", or MIXED. */
export const sizeOf = (host: ControlHost): number | "auto" | typeof MIXED => {
  const px = host.get("fontPx"), token = host.get("fontSize")
  if (px === MIXED) return MIXED
  if (typeof px === "number") return px
  return token === MIXED ? MIXED : token === "auto" ? "auto" : FONT_PX[token as keyof typeof FONT_PX] ?? "auto"
}

const label = (size: ReturnType<typeof sizeOf>): string => (size === MIXED ? "–" : size === "auto" ? m("opt:fontSize:auto") : String(size))

function Panel({ host, close }: { host: ControlHost; close: () => void }) {
  const size = sizeOf(host)
  const field = useRef<HTMLInputElement>(null)
  const apply = (px: number) => { close(); host.set({ fontPx: px }) }
  const commit = () => {
    const n = Math.round(Number(field.current?.value))
    if (Number.isFinite(n) && n > 0) apply(Math.max(FONT_PX_MIN, Math.min(FONT_PX_MAX, n)))
  }
  return (
    <div className="flex min-w-28 flex-col gap-1.5">
      <input ref={field} className="box-border h-(--control-h-sm) rounded-item border border-transparent bg-hover px-2.5 text-small tabular-nums text-fg outline-none [font-family:inherit] focus-visible:border-border-field-focus" inputMode="numeric" aria-label={m("barFontSize")} spellCheck={false} maxLength={3}
        // biome-ignore lint/a11y/noAutofocus: the size box opens from the user's own action and takes the typing straight away.
        autoFocus defaultValue={typeof size === "number" ? size : ""}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); commit() } else if (e.key !== "Escape") e.stopPropagation() }} />
      <MenuList label={m("barFontSize")}>
        {FIT_TYPES.has(host.type) && <MenuRow label={m("opt:fontSize:auto")} lead="check" checked={size === "auto"} onPress={() => { close(); host.set({ fontPx: undefined, fontSize: "auto" }) }} />}
        {FONT_PX_PRESETS.map((n) => <MenuRow key={n} label={String(n)} lead="check" checked={size === n} onPress={() => apply(n)} />)}
      </MenuList>
    </div>
  )
}

export function TextSizeView({ host }: { host: ControlHost }) {
  return <DockMenu label={m("barFontSize")} text={label(sizeOf(host))} panel={(close) => <Panel host={host} close={close} />} />
}
