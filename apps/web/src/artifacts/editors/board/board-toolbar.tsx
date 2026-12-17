// The board's tool bar: the shared Dock over the board's tools, history and zoom. It reads the controller's UI state and calls
// its methods; it draws nothing on the canvas. Narrow: history, then the image tool fold into the "…" menu. Zoom is its own card (BoardZoom).
import {
  Frame,
  Move,
  Shapes,
  Connector,
  Maximize,
  PanelLeft,
  ImagePlus,
  CommentPlus,
  Cursor,
  Pencil,
  Embed,
  Redo,
  Note,
  TextIcon,
  Undo,
  ZoomIn,
  ZoomOut,
  type ZIcon
} from "@zorel/icons"
import { AskAgentButton } from "../../shared/ask-agent-button"
import { FindButton } from "../../shared/find/find-bar"
import { Dock } from "../../shared/dock"
import type { BoardController, Tool, UiState } from "./controller"
import { m } from "./messages"

// Tool -> icon, in the order shown.
// The shapes are ONE entry ("shape"); its options bar picks the kind.
const TOOLS: ReadonlyArray<readonly [Tool, ZIcon]> = [
  ["select", Cursor], ["hand", Move], ["note", Note], ["text", TextIcon], ["shape", Shapes], ["frame", Frame], ["arrow", Connector], ["freehand", Pencil], ["comment", CommentPlus]
]
/** Tools that are the shapes entry (R, O, D pick a kind in it). */
const SHAPE_TOOLS: ReadonlySet<Tool> = new Set<Tool>(["shape", "rect", "ellipse", "diamond"])

export function BoardToolbar({ ui, controller, readOnly, onInsertImage, onInsertEmbed, chatOpen, onAsk, onTool, onFind }: { onFind: () => void; onTool: (tool: Tool) => void; chatOpen: boolean; onAsk: () => void; ui: UiState; controller: BoardController; readOnly: boolean; onInsertImage: () => void; onInsertEmbed: () => void }) {
  return (
    <Dock label={m("toolbar")}>
      <Dock.Group id="tools">
        {TOOLS.map(([tool, icon]) => (
          <Dock.Button key={tool} id={tool} icon={icon} label={m(tool === "shape" ? "shapes" : tool)} pressed={tool === "shape" ? SHAPE_TOOLS.has(ui.tool) : ui.tool === tool} disabled={!controller.canUse(tool)} onPress={() => onTool(tool)} />
        ))}
      </Dock.Group>
      <Dock.Group id="image" foldRank={2}>
        <Dock.Button id="image" icon={ImagePlus} label={m("insertImage")} disabled={readOnly} onPress={onInsertImage} />
        <Dock.Button id="embed" icon={Embed} label={m("insertEmbed")} disabled={readOnly} onPress={onInsertEmbed} />
      </Dock.Group>
      <Dock.Group id="history" foldRank={1}>
        <Dock.Button id="undo" icon={Undo} label={m("undo")} disabled={!ui.canUndo || readOnly} onPress={() => controller.undo()} />
        <Dock.Button id="redo" icon={Redo} label={m("redo")} disabled={!ui.canRedo || readOnly} onPress={() => controller.redo()} />
      </Dock.Group>
      <Dock.Group id="find" foldRank={3}>
        <FindButton onPress={onFind} />
      </Dock.Group>
      <Dock.Overflow label={m("more")} />
      <Dock.Trailing>
        <AskAgentButton label={m("ask")} open={chatOpen} onAsk={onAsk} />
      </Dock.Trailing>
    </Dock>
  )
}

/** Zoom, bottom right: out, level (click fits the view), in, fit. A separate card, so the tool bar keeps the centre. */
export function BoardZoom({ ui, controller, showMap, onToggleMap }: { ui: UiState; controller: BoardController; showMap: boolean; onToggleMap: () => void }) {
  return (
    <Dock label={m("zoom")} place="end">
      <Dock.Group id="zoom">
        {ui.count > 0 && <Dock.Button id="minimap" icon={PanelLeft} label={m("minimap")} pressed={showMap} onPress={onToggleMap} />}
        <Dock.Button id="zoom-out" icon={ZoomOut} label={m("zoomOut")} onPress={() => controller.zoomBy(0.8)} />
        <Dock.Button id="zoom-level" label={m("zoomLevel", { percent: Math.round(ui.zoom * 100) })} text={`${Math.round(ui.zoom * 100)}%`} keepText onPress={() => controller.fitAll()} />
        <Dock.Button id="zoom-in" icon={ZoomIn} label={m("zoomIn")} onPress={() => controller.zoomBy(1.25)} />
        <Dock.Button id="fit" icon={Maximize} label={m("fit")} onPress={() => controller.fitAll()} />
      </Dock.Group>
    </Dock>
  )
}
