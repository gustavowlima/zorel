// "Artefatos / Name" for the top bar: the first part goes back to the list, the name renames in place (click the name
// or the pencil; Enter saves, Escape cancels; an empty name is refused and the field stays open).
import { ArrowLeft, Pencil } from "@zorel/icons"
import { InlineInput, cx } from "@zorel/ui"
import { useState } from "react"
import { useNavigate, useSearchParams } from "react-router"
import { Crumbs, crumbButtonStyles } from "../../shell/crumbs"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import { m } from "./messages"
import { useFolders } from "../../screens/artifacts/use-folders"
import { pathOf } from "../../screens/artifacts/folder-rules"

/** The name as a crumb: the page title, 600 and white, with the pencil after it. */
const NAME = cx(crumbButtonStyles, "gap-1.5 font-semibold tracking-[-0.01em] text-fg [&>svg]:flex-none [&>svg]:text-fg-dim")

interface Props {
  id: string
  title: string
  /** What to show when the name is still the one it was made with (the first heading); a rename starts from it. */
  shown?: string
  /** An artifact that is not Zorel's own keeps the name of its source: shown, not editable. */
  canRename: boolean
  /** Leaves for the list (the route, or closing the side panel). */
  onList: () => void
  heading: "h1" | "h2"
  /** Beside the list the list is already in view: only the name. */
  compact?: boolean
  /** The document that owns this artifact (an inline table): a crumb back to it, between the list and the name. */
  parentId?: string | undefined
  folderId?: string | undefined
}

function ParentCrumb({ id }: { id: string }) {
  const navigate = useNavigate()
  const { state } = useResource(() => engine.artifacts.get(id), ["artifacts"])
  return (
    <Crumbs.Link onPress={() => navigate(`/artifacts/${id}`)}>{state.kind === "ready" ? state.data.title : m("parentFallback")}</Crumbs.Link>
  )
}

export function ArtifactTitle({ id, title, shown = title, canRename, onList, heading: Heading, compact = false, parentId, folderId }: Props) {
  const [draft, setDraft] = useState<string | null>(null)
  const { state: folders } = useFolders()
  const folder = folders.kind === "ready" ? folders.data.find((f) => f.id === folderId) : undefined
  const navigate = useNavigate()
  const folderPath = folder && folders.kind === "ready" ? pathOf(folders.data, folder.id) : undefined
  const backToFolder = () => navigate(`/artifacts?folder=${encodeURIComponent(folder!.id)}`)
  const [error, setError] = useState<string | undefined>()
  const stop = () => { setDraft(null); setError(undefined) }
  const save = (text: string) => {
    const name = text.trim()
    if (name === "") return setError(m("renameEmpty"))
    if (name === title) return stop()
    engine.artifacts.rename(id, name.slice(0, 200)).then(stop, () => setError(m("renameFailed")))
  }
  return (
    <Crumbs>
      {folder && <button type="button" className={cx(crumbButtonStyles, "px-1.5 text-fg-muted hover:text-fg phone:hidden")} aria-label={m("backToFolder")} onClick={backToFolder}><ArrowLeft size={16} /></button>}
      {!compact && <Crumbs.Link onPress={folder ? backToFolder : onList}>{m("crumb")}</Crumbs.Link>}
      {folder && !compact && folderPath?.map((f) => <Crumbs.Link key={f.id} onPress={() => navigate(`/artifacts?folder=${encodeURIComponent(f.id)}`)}>{f.name}</Crumbs.Link>)}
      {folder && compact && folderPath?.map((f) => <Crumbs.Link key={f.id} onPress={() => navigate(`/artifacts?folder=${encodeURIComponent(f.id)}`)}>{f.name}</Crumbs.Link>)}
      {parentId && !folder && <ParentCrumb id={parentId} />}
      {draft === null ? (
        <Crumbs.Current as={Heading}>
          <button type="button" className={cx(NAME, "enabled:hover:bg-hover")} disabled={!canRename} title={canRename ? m("rename") : undefined} onClick={() => setDraft(shown)}>
            <span className="truncate">{shown}</span>
            {canRename && <Pencil size={14} aria-hidden />}
          </button>
        </Crumbs.Current>
      ) : (
        // Same box as the static name (padding, height, font); the pencil keeps its room, hidden, so nothing moves.
        <Crumbs.Current as={Heading}>
          <span className={cx(NAME, "relative bg-hover data-[invalid]:shadow-[inset_0_-1px_0_var(--color-danger)]")} data-invalid={error ? "" : undefined}>
            <span className="invisible block max-w-90 overflow-hidden whitespace-pre" aria-hidden>{draft || " "}</span>
            <InlineInput
              className="absolute top-0 right-6.25 bottom-0 left-1.5 m-0 min-w-0 rounded-none bg-transparent p-0 font-[family-name:inherit] tracking-[inherit] text-ellipsis text-[length:inherit] text-[color:inherit] shadow-none outline-none"
              label={m("renameLabel")}
              value={shown}
              invalid={!!error}
              onText={(text) => { setDraft(text); setError(undefined) }}
              onCommit={(text) => { setDraft(text); save(text) }}
              onCancel={stop}
            />
            {canRename && <Pencil size={14} aria-hidden style={{ visibility: "hidden" }} />}
            {error && <span role="alert" className="zr-visually-hidden">{error}</span>}
          </span>
        </Crumbs.Current>
      )}
    </Crumbs>
  )
}
