// The board's tool bar: the shared Dock over the board's tools, the insert menu and zoom. It reads the controller's UI state and calls
// its methods; it draws nothing on the canvas. Narrow: the insert menu folds into the "…" menu. Zoom is its own card (BoardZoom).
import {
  Frame,
  Move,
  Shapes,
  Connector,
  Fit,
  Layers,
  Locate,
  ImageIcon,
  Plus,
  CommentPlus,
  Cursor,
  Pencil,
  Note,
  TextIcon,
  ZoomIn,
  ZoomOut,
  type ZIcon
} from "@zorel/icons"
import { AskAgentButton } from "../../shared/ask-agent-button"
import { Dock } from "../../shared/dock"
import { historyGroup, type History } from "../../shared/history"
import type { BoardController, Tool, UiState } from "./controller"
import { m } from "./messages"

// Tool -> icon, in the order shown.
// The shapes are ONE entry ("shape"); its options bar picks the kind.
const TOOLS: ReadonlyArray<readonly [Tool, ZIcon]> = [
  ["select", Cursor], ["hand", Move], ["note", Note], ["text", TextIcon], ["shape", Shapes], ["frame", Frame], ["arrow", Connector], ["freehand", Pencil], ["comment", CommentPlus]
]
/** Tools that are the shapes entry (R, O, D pick a kind in it). */
const SHAPE_TOOLS: ReadonlySet<Tool> = new Set<Tool>(["shape", "rect", "ellipse", "diamond"])

export function BoardToolbar({ ui, controller, readOnly, onInsertImage, onInsertEmbed, chatOpen, onAsk, onTool, history }: { /** on a phone: the dock has undo and redo */ history: History | null; onTool: (tool: Tool) => void; chatOpen: boolean; onAsk: () => void; ui: UiState; controller: BoardController; readOnly: boolean; onInsertImage: () => void; onInsertEmbed: () => void }) {
  return (
    <Dock label={m("toolbar")}>
      {history && historyGroup(history)}
      <Dock.Group id="tools">
        {TOOLS.map(([tool, icon]) => (
          <Dock.Button key={tool} id={tool} icon={icon} label={m(tool === "shape" ? "shapes" : tool)} pressed={tool === "shape" ? SHAPE_TOOLS.has(ui.tool) : ui.tool === tool} disabled={!controller.canUse(tool)} onPress={() => onTool(tool)} />
        ))}
      </Dock.Group>
      <Dock.Group id="insert" foldRank={1}>
        <Dock.Menu
          icon={Plus}
          label={m("insert")}
          text={m("insert")}
          disabled={readOnly}
          rows={[{ type: "row", id: "image", icon: ImageIcon, label: m("insertImage"), onPress: onInsertImage }, { type: "row", id: "embed", icon: Layers, label: m("insertEmbed"), onPress: onInsertEmbed }]}
        />
      </Dock.Group>
      <Dock.Overflow label={m("more")} />
      <Dock.Trailing>
        <AskAgentButton label={m("ask")} open={chatOpen} onAsk={onAsk} />
      </Dock.Trailing>
    </Dock>
  )
}

/** Zoom, bottom right: out, level (a click goes to 100%), in, fit. A separate card, so the tool bar keeps the centre. */
export function BoardZoom({ ui, controller, showMap, onToggleMap }: { ui: UiState; controller: BoardController; showMap: boolean; onToggleMap: () => void }) {
  return (
    <Dock label={m("zoom")} place="end">
      <Dock.Group id="zoom">
        {ui.count > 0 && <Dock.Button id="minimap" icon={Locate} label={m("minimap")} pressed={showMap} onPress={onToggleMap} />}
        <Dock.Button id="zoom-out" icon={ZoomOut} label={m("zoomOut")} onPress={() => controller.zoomBy(0.8)} />
        <Dock.Button id="zoom-level" label={m("zoomLevel", { percent: Math.round(ui.zoom * 100) })} text={`${Math.round(ui.zoom * 100)}%`} keepText onPress={() => controller.zoomBy(1 / ui.zoom)} />
        <Dock.Button id="zoom-in" icon={ZoomIn} label={m("zoomIn")} onPress={() => controller.zoomBy(1.25)} />
        <Dock.Button id="fit" icon={Fit} label={m("fit")} onPress={() => controller.fitAll()} />
      </Dock.Group>
    </Dock>
  )
}
