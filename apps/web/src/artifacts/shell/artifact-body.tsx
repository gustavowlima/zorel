// What fills the shell: an editable kind loads its editor from EDITORS (a lazy chunk), every other kind opens the viewers.
// While an old version is shown the body is that version, read-only, through the viewers (its diff is in the history drawer).
import type { ArtifactMeta, ArtifactVersion, EditableKind, SelectionContext } from "@zorel/client"
import { ContentView } from "../../components/viewers"
import { Failed, Loading } from "../../components/loaded"
import { useResource } from "../../state/resource"
import { EDITORS } from "../editors/registry"
import { MenuHost } from "./menu-host"
import { m } from "./messages"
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
  onAsk: () => void
}


function EditorBody({ artifact, onSelection, onAsk, kind }: Props & { kind: EditableKind }) {
  const { state, reload } = useResource(async () => (await EDITORS[kind]()).default)
  const { room, writable } = useRoom(artifact)
  if (state.kind === "loading") return <Loading />
  if (state.kind === "failed") return <Failed onRetry={reload} text={m("editorFailed")} detail={state.message} />
  const Editor = state.data.Editor
  const readOnly = artifact.access !== "edit" || room === null || !writable
  return (
    <MenuHost menus={state.data.menus} readOnly={readOnly} onAsk={onAsk}>
      {(onMenu) => <Editor artifact={artifact} room={room} readOnly={readOnly} onSelection={onSelection} onMenu={onMenu} />}
    </MenuHost>
  )
}

function ViewerBody({ artifact, viewing }: Props) {
  const source = useSource(artifact, viewing ?? artifact.currentVersion)
  return <ContentView source={source} />
}

export function ArtifactBody(props: Props) {
  const { kind } = props.artifact
  // An old version is read through the viewers; its diff against the one before is in the history drawer.
  return isEditable(kind) && props.viewing === null ? <EditorBody key={kind} {...props} kind={kind} /> : <ViewerBody {...props} />
}
