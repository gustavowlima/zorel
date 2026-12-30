// A data table inside a document: the table artifact shown IN PLACE and editable (not a preview card). A strip with the
// table's name (renames in place), "Open as page" and a "..." menu, then the table editor of the artifact in its own live
// room, with a fixed maximum height (the grid scrolls inside, virtualised). A source that is denied, gone or in the trash is
// the shared embed card of its own state. Loading is the shared centred spinner in a box of the same size: nothing jumps.
import type { ArtifactMeta, ArtifactRef } from "@zorel/client"
import { Button, CenterSpinner, ConfirmDialog, IconButton, Menu, type MenuEntry } from "@zorel/ui"
import { ExternalLink, Link, Copy, More, Table, Trash, Unlink } from "@zorel/icons"
import { useEffect, useState } from "react"
import { engine } from "../../../../engine"
import { useResource } from "../../../../state/resource"
import { NoComments } from "../../../comments/use-comments"
import { EmbedCard, linkOfRef, routeOfRef } from "../../../shared/embed"
import { MenuHost } from "../../../shell/menu-host"
import { useAwarenessTick } from "../../awareness-hooks"
import { TableEditor } from "../../table/editor"
import { HeaderTools } from "../../../shared/header-tools"
import { menus } from "../../table/menus"
import { m } from "./messages"
import { useTableRoom } from "./table-room"
import "../../../shared/palette.css"
import { DataTableFrame, DataTableLoading } from "./data-table-frame"
import { ErrorStrip } from "../../chrome"

interface Props {
  readonly reference: ArtifactRef
  /** The document that shows the block, and whether the person may change it. */
  readonly docId: string
  readonly editable: boolean
  /** Takes this block off the document (the table is not touched). */
  onUnlink(): void
  /** Shows a copy of the table as a block after this one. */
  onDuplicated(id: string): void
}

const noop = () => undefined

function Title({ meta, canRename }: { meta: ArtifactMeta; canRename: boolean }) {
  const [draft, setDraft] = useState(meta.title)
  const [invalid, setInvalid] = useState(false)
  useEffect(() => setDraft(meta.title), [meta.title])
  const commit = () => {
    const name = draft.trim()
    if (name === "") return void (setInvalid(true), setDraft(meta.title))
    setInvalid(false)
    if (name !== meta.title) void engine.artifacts.rename(meta.id, name.slice(0, 200)).catch(() => setDraft(meta.title))
  }
  return (
    <input
      className="h-(--control-h-sm) min-w-0 flex-1 rounded-item bg-transparent px-1.5 text-body font-medium text-ellipsis text-fg outline-none [font-family:inherit] not-read-only:hover:bg-hover not-read-only:focus-visible:bg-field not-read-only:focus-visible:shadow-[0_0_0_2px_var(--color-accent)] aria-invalid:shadow-[0_0_0_2px_var(--color-danger)]"
      value={draft}
      readOnly={!canRename}
      maxLength={200}
      aria-label={m("titleLabel")}
      aria-invalid={invalid || undefined}
      title={invalid ? m("titleEmpty") : undefined}
      spellCheck={false}
      onChange={(e) => (setInvalid(false), setDraft(e.target.value))}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur()
        else if (e.key === "Escape") (setDraft(meta.title), e.currentTarget.blur())
      }}
    />
  )
}

/** A frame the size the table will have, so the box does not move when it loads. */
const Loading = () => (
  <DataTableLoading>
    <CenterSpinner label={m("loading")} />
  </DataTableLoading>
)

export default function DataTableBlock({ reference, docId, editable, onUnlink, onDuplicated }: Props) {
  const id = reference.artifact
  const { state } = useResource(() => engine.artifacts.get(id), ["artifacts"])
  const { room, writable } = useTableRoom(id)
  const tick = useAwarenessTick(room)
  const [asking, setAsking] = useState(false)
  const [copied, setCopied] = useState(false)
  const [problem, setProblem] = useState<string | undefined>()
  if (state.kind === "loading") return <Loading />
  if (state.kind === "failed" || state.data.trashedAt !== null) return <EmbedCard reference={reference} size="md" editable={editable} onUnlink={onUnlink} />
  const meta = state.data
  const owner = meta.parentId === docId
  const canEdit = editable && meta.access === "edit"
  const readOnly = !canEdit || !writable
  const agentWorking = !!room && [...room.awareness.states()].some(([client, p]) => client !== room.doc.clientID && p.kind === "agent" && p.working)
  void tick
  const open = () => {
    window.location.hash = `#${routeOfRef({ artifact: id, mode: "live" })}`
  }
  const fail = (e: unknown) => setProblem(m("actionFailed", { reason: e instanceof Error ? e.message : String(e) }))
  const entries: MenuEntry[] = [
    { id: "open", label: m("openPage"), icon: ExternalLink },
    { id: "link", label: copied ? m("copied") : m("copyLink"), icon: Link },
    ...(canEdit ? [{ id: "duplicate", label: m("duplicate"), icon: Copy }] : []),
    ...(editable ? [{ id: "remove", label: owner && canEdit ? m("remove") : m("unlink"), icon: owner && canEdit ? Trash : Unlink, danger: true }] : [])
  ]
  const act = (action: string) => {
    if (action === "open") open()
    else if (action === "link") void navigator.clipboard?.writeText(linkOfRef({ artifact: id, mode: "live" })).then(() => setCopied(true), () => undefined)
    else if (action === "duplicate") void engine.artifacts.copyVersion(id, meta.currentVersion, `${meta.title} · ${m("duplicateSuffix")}`).then((made) => onDuplicated(made.id), fail)
    else if (action === "remove") setAsking(true)
  }
  const ownerDelete = owner && canEdit
  const confirm = () => {
    setAsking(false)
    if (ownerDelete) void engine.artifacts.trash(id).then(onUnlink, fail)
    else onUnlink()
  }
  // React events cross the node view portal: the document's own context menu must not open over the table's.
  return (
    <DataTableFrame role="group" aria-label={m("block", { title: meta.title })} data-working={agentWorking || undefined} onContextMenu={(e) => e.stopPropagation()}>
      <div className="box-border flex min-h-[calc(var(--control-h-sm)+var(--inset-card)*2)] items-center gap-2 p-2 pb-0">
        <Table size={16} aria-hidden className="flex-none text-fg-muted" />
        <Title meta={meta} canRename={canEdit} />
        <Button size="sm" variant="ghost" className="max-[640px]:hidden" onPress={open}>
          <ExternalLink size={14} aria-hidden />
          {m("openPage")}
        </Button>
        <Menu trigger={<IconButton icon={More} label={m("more")} />} items={entries} onAction={act} />
      </div>
      {problem && <ErrorStrip className="mt-1 mb-0" onDismiss={() => setProblem(undefined)}>{problem}</ErrorStrip>}
      <div className="flex min-h-40 max-h-110 flex-col max-[640px]:max-h-90">
        <MenuHost menus={menus} readOnly={readOnly}>
          {(onMenu) => (
            <HeaderTools.Provider /* its tools stay on the block, not in the document's header */ value={null}>
              <NoComments>
                <TableEditor artifact={meta} room={room} readOnly={readOnly} onSelection={noop} onMenu={onMenu} />
              </NoComments>
            </HeaderTools.Provider>
          )}
        </MenuHost>
      </div>
      <ConfirmDialog
        isOpen={asking}
        title={ownerDelete ? m("removeTitle") : m("unlinkTitle")}
        body={ownerDelete ? m("removeBody") : m("unlinkBody")}
        action={ownerDelete ? m("remove") : m("unlink")}
        cancel={m("cancel")}
        onCancel={() => setAsking(false)}
        onConfirm={confirm}
      />
    </DataTableFrame>
  )
}
