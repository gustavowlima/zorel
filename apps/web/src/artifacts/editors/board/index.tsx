// The board editor module (spec 044, W7): Canvas 2D behind a `Renderer`, input apart from rendering, toolbar and menus as
// data, Yjs-native scene. The shell frames it; this module draws no header and no side panel.
import type { ArtifactMeta, SelectionContext } from "@zorel/client"
import { Failed, Loading } from "../../../components/loaded"
import type { EditorModule, EditorProps } from "../../shell/types"
import { BoardCanvas } from "./board-canvas"
import { BoardDiff } from "./diff"
import { menus } from "./menus"
import { m } from "./messages"
import { useBoardSource } from "./use-board-room"

function BoardEditor({ artifact, room, readOnly, onSelection, onMenu }: EditorProps) {
  const source = useBoardSource(artifact, room)
  if (source.kind === "loading") return <Loading label={m("loading")} />
  if (source.kind === "failed") return <Failed text={m("failed")} detail={source.message} />
  const { room: live, forceReadOnly, notice } = source.data
  return <BoardCanvas artifact={artifact as ArtifactMeta} room={live} readOnly={readOnly || forceReadOnly} {...(notice ? { notice } : {})} onSelection={onSelection as (ctx: SelectionContext | null) => void} onMenu={onMenu} />
}

const editor: EditorModule = { Editor: BoardEditor, menus, Diff: BoardDiff }
export default editor
