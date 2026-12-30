// The dialogs of the folder actions (new, rename, move, delete) behind one request: `ask(...)` opens the one that fits, a
// lookup by the request's kind. A refusal of the server (name taken, too deep...) shows as a sentence in the dialog, which stays open.
import { t } from "@zorel/i18n"
import { ConfirmDialog, PromptDialog } from "@zorel/ui"
import type { AccessGain, ArtifactFolder, ArtifactMeta } from "@zorel/client"
import { type ReactNode, useState } from "react"
import { engine } from "../../engine"
import { FolderPicker } from "./folder-picker"
import { FolderShareDialog, NewFolderDialog } from "./folder-form"
import { folderErrorKey, widensOf } from "./folder-rules"
import { WidenDialog } from "./widen-dialog"
import { m } from "./messages"

export type FolderRequest =
  | { kind: "new"; parentId: string | null }
  | { kind: "rename"; folder: ArtifactFolder }
  | { kind: "move-folder"; folder: ArtifactFolder }
  | { kind: "move-artifact"; artifact: ArtifactMeta }
  | { kind: "delete"; folder: ArtifactFolder }
  | { kind: "share"; folder: ArtifactFolder }
  /** A move that would give more people access, waiting for the person's yes (`again` repeats it confirmed). */
  | { kind: "widen"; name: string; gains: readonly AccessGain[]; again: () => Promise<unknown> }

interface Ctx {
  folders: readonly ArtifactFolder[]
  error: string | undefined
  close: () => void
  /** Runs a call; a refusal shows in the open dialog, and a move that widens access asks first (`name` is what moves). */
  attempt: (job: (confirm: boolean) => Promise<unknown>, name: string) => void
  /** A failure with no dialog to show it in (the delete confirmation) goes to the screen's banner. */
  problem: (text: string) => void
}

type View<K extends FolderRequest["kind"]> = (request: Extract<FolderRequest, { kind: K }>, ctx: Ctx) => ReactNode
const VIEWS: { [K in FolderRequest["kind"]]: View<K> } = {
  new: ({ parentId }, c) => <NewFolderDialog error={c.error} onCancel={c.close} onSubmit={(name, share) => c.attempt(() => engine.folders.create(name, parentId, share), name)} />,
  rename: ({ folder }, c) => (
    <PromptDialog isOpen title={m("renameFolderTitle")} label={m("folderNameLabel")} initial={folder.name} confirm={m("saveFolder")} cancel={t("common.cancel")} {...(c.error && { error: c.error })} onCancel={c.close}
      onSubmit={(name) => name && (name === folder.name ? c.close() : c.attempt(() => engine.folders.rename(folder.id, name), name))} />
  ),
  "move-folder": ({ folder }, c) => (
    <FolderPicker title={m("moveTitle", { title: folder.name })} folders={c.folders} moving={{ kind: "folder", id: folder.id }} currentParentId={folder.parentId} {...(c.error && { error: c.error })} onCancel={c.close}
      onPick={(parentId) => c.attempt((confirm) => engine.folders.move(folder.id, parentId, confirm), folder.name)} />
  ),
  "move-artifact": ({ artifact }, c) => (
    <FolderPicker title={m("moveTitle", { title: artifact.title })} folders={c.folders} moving={{ kind: "artifact" }} currentParentId={artifact.folderId ?? null} {...(c.error && { error: c.error })} onCancel={c.close}
      onPick={(folderId) => c.attempt((confirm) => engine.artifacts.move(artifact.id, folderId, confirm), artifact.title)} />
  ),
  delete: ({ folder }, c) => (
    <ConfirmDialog isOpen title={m("deleteFolderTitle", { name: folder.name })} body={m("deleteFolderBody", { place: c.folders.find((f) => f.id === folder.parentId)?.name ?? m("placeRoot") })} action={m("deleteFolderAction")} cancel={t("common.cancel")} onCancel={c.close}
      onConfirm={() => { c.close(); void engine.folders.remove(folder.id).catch((e) => c.problem(sentence(e))) }} />
  ),

  share: ({ folder }, c) => <FolderShareDialog folder={folder} onClose={c.close} />,
  widen: ({ name, gains, again }, c) => <WidenDialog name={name} gains={gains} onCancel={c.close} onConfirm={() => void again().then(c.close, (e) => { c.close(); c.problem(sentence(e)) })} />
}

const sentence = (error: unknown) => {
  const key = folderErrorKey(error)
  return key ? m(key) : m("folderFailed", { reason: error instanceof Error ? error.message : String(error) })
}

export function useFolderDialogs(folders: readonly ArtifactFolder[], problem: (text: string) => void) {
  const [request, setRequest] = useState<FolderRequest | null>(null)
  const [error, setError] = useState<string | undefined>()
  const close = () => { setRequest(null); setError(undefined) }
  // A refusal goes to `report`; a move the engine says would widen access becomes the confirmation dialog.
  const run = (job: (confirm: boolean) => Promise<unknown>, name: string, report: (e: unknown) => void) =>
    void job(false).then(close, (e) => {
      const gains = widensOf(e)
      if (gains) { setError(undefined); setRequest({ kind: "widen", name, gains, again: () => job(true) }) } else report(e)
    })
  const ctx: Ctx = { folders, error, close, problem, attempt: (job, name) => run(job, name, (e) => setError(sentence(e))) }
  const view = request && (VIEWS[request.kind] as View<FolderRequest["kind"]>)(request as never, ctx)
  return {
    ask: (next: FolderRequest) => { setError(undefined); setRequest(next) },
    /** Files an artifact without a dialog (a drag onto a folder): a refusal is the screen's banner, a widening move asks first. */
    moveArtifact: (a: Pick<ArtifactMeta, "id" | "title">, folderId: string | null, done?: () => void) => run((confirm) => engine.artifacts.move(a.id, folderId, confirm).then(done), a.title, (e) => problem(sentence(e))),
    dialog: view ?? null
  }
}
