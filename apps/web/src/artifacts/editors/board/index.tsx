// The board editor module (spec 044, W7): Canvas 2D behind a `Renderer`, input apart from rendering, toolbar and menus as
// data, Yjs-native scene. The shell frames it; this module draws no header and no side panel.
import type { ArtifactMeta, SelectionContext } from "@zorel/client"
import { BoardFormatError, emptyBoard, parseBoard } from "@zorel/board-core"
import { CenterSpinner } from "@zorel/ui"
import { Failed } from "../../../components/loaded"
import type { EditorModule, EditorProps } from "../../shell/types"
import { BoardCanvas } from "./board-canvas"
import { BoardDiff } from "./diff"
import { menus } from "./menus"
import { m } from "./messages"
import { localRoom, useBoardSource } from "./use-board-room"

function BoardEditor({ artifact, room, readOnly, onSelection, onMenu, onAsk, chatOpen, focus }: EditorProps) {
  const source = useBoardSource(artifact, room)
  if (source.kind === "loading") return <CenterSpinner label={m("loading")} />
  if (source.kind === "failed") return <Failed text={m("failed")} detail={source.message} />
  const { room: live, forceReadOnly, notice } = source.data
  return <BoardCanvas artifact={artifact as ArtifactMeta} room={live} readOnly={readOnly || forceReadOnly} {...(notice ? { notice } : {})} onSelection={onSelection as (ctx: SelectionContext | null) => void} onMenu={onMenu} chatOpen={!!chatOpen} onAsk={() => onAsk?.("toggle")} target={focus?.item ?? focus?.frame} />
}

/** An old version: the board as saved, in a local room. */
const roomOfSnapshot = (bytes: Uint8Array) => {
  if (!bytes.length) return localRoom(emptyBoard())
  try {
    return localRoom(parseBoard(new TextDecoder().decode(bytes)).board)
  } catch (e) {
    if (e instanceof BoardFormatError) return null
    throw e
  }
}

const editor: EditorModule = { Editor: BoardEditor, menus, Diff: BoardDiff, roomOfSnapshot }
export default editor
