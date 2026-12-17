// The options bar of the active creation tool, floating right above the bottom tool bar (same card as the selection bar):
//
//   <ToolOptions label="Tool options">
//     <ToolOptions.Group>…controls…</ToolOptions.Group>      // a hairline between groups
//   </ToolOptions>
//
// `ToolOptionsFor` picks the groups of the active tool from TOOL_CONTROLS (a dictionary, no chain on the tool) and gives the
// controls a host that reads and writes the tool's options, so choosing a kind or a colour sets what the NEXT element gets.
import { colorsUsed } from "@zorel/board-core"
import type { ReactNode } from "react"
import { DockCard } from "../../../shared/dock"
import { type ControlId, VIEWS } from "../controls/controls"
import { type ControlHost, defaultOf } from "../controls/host"
import type { BoardController, Tool, UiState } from "../controller"
import { m } from "../messages"
import { type PrefTool, TYPE_OF_PREF_TOOL } from "./prefs"

function Group({ children }: { children: ReactNode }) {
  return <>{children}</>
}

function Card({ label, children }: { label: string; children: ReactNode }) {
  return <div className="brd-opts pointer-events-none absolute inset-x-0 bottom-18 z-21 flex justify-center px-3 animate-[brd-opts-in_var(--dur-fast)_var(--ease-out)] motion-reduce:animate-none">
      <DockCard label={label} className="brd-opts-card pointer-events-auto overflow-x-auto [scrollbar-width:none]">{children}</DockCard>
    </div>
}

export const ToolOptions = Object.assign(Card, { Group })

interface ToolControls { readonly pref: PrefTool; readonly groups: ReadonlyArray<readonly ControlId[]> }
const SHAPE: ToolControls = { pref: "shape", groups: [["kinds"], ["swatches"]] }

/** Creation tool -> its options. A tool absent here (select, hand, frame, image) has no bar. */
export const TOOL_CONTROLS: Readonly<Partial<Record<Tool, ToolControls>>> = {
  shape: SHAPE, rect: SHAPE, ellipse: SHAPE, diamond: SHAPE,
  note: { pref: "note", groups: [["swatches"], ["noteSize"]] },
  text: { pref: "text", groups: [["font", "textColor", "textWeight", "textSize", "align"]] },
  arrow: { pref: "arrow", groups: [["route", "startHead", "endHead"], ["line"], ["swatches"]] },
  freehand: { pref: "freehand", groups: [["weight"], ["swatches"]] }
}

export const optionsHost = (c: BoardController, ui: UiState, pref: PrefTool): ControlHost => {
  const type = TYPE_OF_PREF_TOOL[pref]
  return {
    type, used: colorsUsed(c.shown),
    get: (field) => ui.prefs[pref][field] ?? defaultOf(type, field),
    set: (patch) => { c.setPrefs(pref, { ...patch }); if ("shape" in patch) c.setTool("shape") }
  }
}

export function ToolOptionsFor({ controller, ui }: { controller: BoardController; ui: UiState }) {
  const spec = TOOL_CONTROLS[ui.tool]
  if (!spec || !controller.canEdit || ui.editing) return null
  const host = optionsHost(controller, ui, spec.pref)
  return (
    <ToolOptions label={m("toolOptions")}>
      {spec.groups.map((ids) => (
        <ToolOptions.Group key={ids.join()}>
          {ids.map((id) => { const View = VIEWS[id]; return <View key={id} host={host} /> })}
        </ToolOptions.Group>
      ))}
    </ToolOptions>
  )
}
