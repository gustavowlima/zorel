// What fills the shell: an editable kind loads its editor from EDITORS (a lazy chunk), every other kind opens the viewers.
// While an old version is shown the body is that version, read-only: in the kind's own editor when it can open a saved
// version as a local room (sheet, board), otherwise through the viewers (its diff is in the history drawer).
import { useMemo } from "react"
import type { ArtifactMeta, ArtifactVersion, EditableKind, SelectionContext } from "@zorel/client"
import { ContentView } from "../../components/viewers"
import { CenterSpinner } from "@zorel/ui"
import { Failed } from "../../components/loaded"
import { useResource } from "../../state/resource"
import { EDITORS } from "../editors/registry"
import { artifactBytes } from "./bytes"
import { MenuHost } from "./menu-host"
import { m } from "./messages"
import type { ArtifactFacts, EditorFocus } from "./types"
import { fillFields } from "./field-text"
import { useRoom } from "./use-room"
import { useSource } from "./use-source"

/** An editable kind is one the registry has an editor for. */
export const isEditable = (kind: string): kind is EditableKind => kind in EDITORS

interface Props {
  artifact: ArtifactMeta
  versions: readonly ArtifactVersion[]
  /** The old version to show, or null for the current one. */
  viewing: number | null
  onSelection: (ctx: SelectionContext | null) => void
  /** The person chose "Pedir ao agente" in an editor menu: the shell opens the Conversa panel. */
  onAsk: (mode: "open" | "toggle") => void
  chatOpen: boolean
  facts?: ArtifactFacts | undefined
  focus?: EditorFocus | undefined
}


function EditorBody({ artifact, onSelection, onAsk, chatOpen, facts, focus, kind }: Props & { kind: EditableKind }) {
  const { state, reload } = useResource(async () => (await EDITORS[kind]()).default)
  const { room, writable } = useRoom(artifact)
  if (state.kind === "loading") return <CenterSpinner label={m("loading")} />
  if (state.kind === "failed") return <Failed onRetry={reload} text={m("editorFailed")} detail={state.message} />
  const Editor = state.data.Editor
  const readOnly = artifact.access !== "edit" || room === null || !writable
  return (
    <MenuHost menus={state.data.menus} readOnly={readOnly} onAsk={onAsk}>
      {(onMenu) => <Editor artifact={artifact} room={room} readOnly={readOnly} facts={facts} focus={focus} onAsk={onAsk} chatOpen={chatOpen} onSelection={onSelection} onMenu={onMenu} />}
    </MenuHost>
  )
}

function ViewerBody({ artifact, viewing, versions, facts }: Props) {
  // An old version of a document shows its fields as they were then: updated when it was saved, by its author.
  const shown = versions.find((v) => v.n === viewing)
  // biome-ignore lint/correctness/useExhaustiveDependencies: depends on the individual facts and `shown?.createdAt`, not the `facts` and `shown` objects, which are new on every render.
  const fill = useMemo(
    () => (artifact.kind === "document" ? (text: string) => fillFields(text, { ...facts, ...(shown && { updatedAt: shown.createdAt }) }) : undefined),
    [artifact.kind, facts?.creator, facts?.createdAt, facts?.updatedAt, facts?.lastEditor, shown?.createdAt]
  )
  const source = useSource(artifact, viewing ?? artifact.currentVersion, fill)
  return <ContentView source={source} />
}

/** An old version in the kind's own editor on a local room, read-only; the viewers when the kind cannot or the file is unreadable. */
function VersionBody(props: Props & { kind: EditableKind; version: number }) {
  const { artifact, kind, version, facts, onAsk, chatOpen, onSelection } = props
  const loaded = useResource(async () => {
    const [mod, bytes] = await Promise.all([EDITORS[kind]().then((x) => x.default), artifactBytes(artifact.id, version)])
    return { mod, room: mod.roomOfSnapshot?.(new Uint8Array(bytes)) ?? null }
  })
  if (loaded.state.kind === "loading") return <CenterSpinner label={m("loading")} />
  if (loaded.state.kind === "failed") return <Failed onRetry={loaded.reload} text={m("editorFailed")} detail={loaded.state.message} />
  const { mod, room } = loaded.state.data
  if (!room) return <ViewerBody {...props} />
  const Editor = mod.Editor
  return (
    <MenuHost menus={mod.menus} readOnly onAsk={onAsk}>
      {(onMenu) => <Editor artifact={artifact} room={room} readOnly facts={facts} onAsk={onAsk} chatOpen={chatOpen} onSelection={onSelection} onMenu={onMenu} />}
    </MenuHost>
  )
}

export function ArtifactBody(props: Props) {
  const { kind } = props.artifact
  if (!isEditable(kind)) return <ViewerBody {...props} />
  if (props.viewing === null) return <EditorBody key={kind} {...props} kind={kind} />
  return <VersionBody key={`${kind}:${props.viewing}`} {...props} kind={kind} version={props.viewing} />
}
