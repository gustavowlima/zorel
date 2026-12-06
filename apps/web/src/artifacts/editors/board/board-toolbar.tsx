// The board's tool row, built from the shared Toolbar. It reads the controller's UI state and calls its methods; it draws nothing on the canvas.
import { Circle, Diamond, Frame, Hand, Maximize, ImagePlus, MousePointer2, MoveUpRight, Pencil, Redo2, Square, StickyNote, Type, Undo2, ZoomIn, ZoomOut } from "lucide-react"
import { ToolButton, Toolbar, ToolSeparator } from "@zorel/ui"
import type { LucideIcon } from "lucide-react"
import type { BoardController, Tool, UiState } from "./controller"
import { m } from "./messages"

// Tool -> icon, in the order shown.
const TOOLS: ReadonlyArray<readonly [Tool, LucideIcon]> = [
  ["select", MousePointer2], ["hand", Hand], ["note", StickyNote], ["text", Type], ["rect", Square], ["ellipse", Circle], ["diamond", Diamond], ["frame", Frame], ["arrow", MoveUpRight], ["freehand", Pencil]
]

export function BoardToolbar({ ui, controller, readOnly, onInsertImage }: { ui: UiState; controller: BoardController; readOnly: boolean; onInsertImage: () => void }) {
  return (
    <div className="brd-bar">
      <Toolbar label={m("toolbar")}>
        {TOOLS.map(([tool, icon]) => (
          <ToolButton key={tool} icon={icon} label={m(tool)} pressed={ui.tool === tool} disabled={readOnly && tool !== "select" && tool !== "hand"} onPress={() => controller.setTool(tool)} />
        ))}
        <ToolButton icon={ImagePlus} label={m("insertImage")} disabled={readOnly} onPress={onInsertImage} />
        <ToolSeparator />
        <ToolButton icon={Undo2} label={m("undo")} disabled={!ui.canUndo || readOnly} onPress={() => controller.undo()} />
        <ToolButton icon={Redo2} label={m("redo")} disabled={!ui.canRedo || readOnly} onPress={() => controller.redo()} />
        <ToolSeparator />
        <ToolButton icon={ZoomOut} label={m("zoomOut")} onPress={() => controller.zoomBy(0.8)} />
        <ToolButton label={m("zoomLevel", { percent: Math.round(ui.zoom * 100) })} text={`${Math.round(ui.zoom * 100)}%`} onPress={() => controller.fitAll()} />
        <ToolButton icon={ZoomIn} label={m("zoomIn")} onPress={() => controller.zoomBy(1.25)} />
        <ToolButton icon={Maximize} label={m("fit")} onPress={() => controller.fitAll()} />
      </Toolbar>
    </div>
  )
}
