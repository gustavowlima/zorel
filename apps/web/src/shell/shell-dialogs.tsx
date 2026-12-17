// The sidebar's dialogs: rename a chat, add a project (GPUI chat_actions.rs and sidebar_actions.rs).
import { t } from "@zorel/i18n"
import { Button, Dialog, Field, IconButton, Note, Segmented, Skeleton } from "@zorel/ui"
import { ArrowUp, FolderOpen, House } from "@zorel/icons"
import { useEffect, useRef, useState } from "react"
import { engine } from "../engine"
import { platform } from "../platform"
import { DialogForm } from "./dialog-form"
import { follows, projectRequest, suggestedName, type Where } from "./project-form"

export const TITLE_MAX = 80

/** A chat's new name: trimmed, at most 80 characters, not empty. */
export function cleanTitle(raw: string): string | undefined {
  const title = [...raw.trim()].slice(0, TITLE_MAX).join("").trimEnd()
  return title === "" ? undefined : title
}

export function RenameChatDialog({ chatId, title, onClose, onDone }: { chatId: string; title: string; onClose: () => void; onDone: () => void }) {
  const [value, setValue] = useState(title)
  const [error, setError] = useState<string>()
  const clean = cleanTitle(value)
  const save = () => {
    if (!clean) return
    engine.workspaces.renameChat(chatId, clean).then(onDone, (e: Error) => setError(e.message))
  }
  return (
    <Dialog title={t("chat.renameTitle")} isOpen onClose={onClose} size="sm">
      <DialogForm onSubmit={(e) => (e.preventDefault(), save())}>
        <Field label={t("common.rename")} value={value} onChange={setValue} autoFocus />
        {error && <Note tone="danger">{error}</Note>}
        <div className="zr-dialog-actions">
          <Button variant="ghost" onPress={onClose}>{t("common.cancel")}</Button>
          <Button variant="primary" type="submit" isDisabled={!clean}>{t("common.save")}</Button>
        </div>
      </DialogForm>
    </Dialog>
  )
}

/** The subfolders of one folder: pick one, go up, or use the folder shown (the GPUI folder_browser.rs). */
function FolderBrowser({ start, onPick }: { start?: string; onPick: (dir: string) => void }) {
  const [dir, setDir] = useState<string | undefined>(start || undefined)
  const [listing, setListing] = useState<Awaited<ReturnType<typeof engine.workspaces.folders>>>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    setFailed(false)
    engine.workspaces.folders(dir).then(
      (l) => live && setListing(l),
      () => live && setFailed(true)
    )
    return () => {
      live = false
    }
  }, [dir])
  if (failed) return <Note tone="danger">{t("project.cantOpenFolder")}</Note>
  if (!listing) return <Skeleton rows={3} row="line" label={t("common.loading")} />
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <IconButton icon={ArrowUp} label={t("project.up")} isDisabled={listing.parent === null} onPress={() => listing.parent !== null && setDir(listing.parent)} />
        <IconButton icon={House} label={t("project.home")} onPress={() => setDir(listing.home)} />
        <span className="min-w-0 flex-1 truncate text-fg-secondary">{listing.dir}</span>
        <Button size="sm" variant="secondary" onPress={() => onPick(listing.dir)}>{t("project.useFolder")}</Button>
      </div>
      <ul className="m-0 max-h-55 list-none overflow-y-auto rounded-card border border-border bg-surface p-1" aria-label={listing.dir}>
        {listing.folders.length === 0 && <li><Note>{t("project.noFolders")}</Note></li>}
        {listing.folders.map((f) => (
          <li key={f.path}>
            <Button variant="ghost" className="w-full justify-start" aria-label={t("project.open", { name: f.name })} onPress={() => setDir(f.path)}>
              <FolderOpen size={16} aria-hidden /> {f.name}
              {f.git && <span className="ml-auto text-label text-fg-muted">{t("project.gitRepo")}</span>}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  )
}

const MISSING = { name: undefined, folder: "project.needsFolder", repository: "project.needsRepository" } as const

/** Add project: its name, and where its files live: nowhere yet, a folder, or a git repository the engine clones. */
export function NewProjectDialog({ onClose, onCreated, start = "none" }: { onClose: () => void; onCreated: (projectId: string) => void; /** Where the project starts from when the dialog opens (the empty Projects page offers a folder). */ start?: Where }) {
  // In a browser the folder is one of the server's, not of this computer.
  const web = platform.kind === "web"
  const [where, setWhere] = useState<Where>(start)
  const [name, setName] = useState("")
  const [folder, setFolder] = useState("")
  const [repo, setRepo] = useState("")
  const [cloneInto, setCloneInto] = useState("")
  const [browsing, setBrowsing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  // The name follows the folder or repository until the person types one.
  const form = useRef({ named: false, applied: "" })

  const follow = (next: { where: Where; folder: string; repo: string }) => {
    const suggested = suggestedName(next.where, next.folder, next.repo)
    if (!follows(form.current, suggested)) return
    form.current.applied = suggested
    setName(suggested)
  }

  const submit = () => {
    const request = projectRequest({ where, name, folder, repo, cloneInto })
    if ("missing" in request) {
      const key = MISSING[request.missing]
      if (key) setError(t(key))
      return
    }
    setBusy(true)
    setError(undefined)
    engine.workspaces.createProject(request.body).then(
      (project) => onCreated(project.id),
      (e: unknown) => {
        setBusy(false)
        setError(engine.workspaces.refusalOf(e, (reason) => t(`workspace.invalid.${reason}` as "workspace.invalid.missing")))
      }
    )
  }

  const browse = (
    <IconButton icon={FolderOpen} label={t("project.browse")} variant="secondary" onPress={() => setBrowsing((b) => !b)} />
  )
  return (
    <Dialog title={t("project.addTitle")} isOpen onClose={busy ? () => {} : onClose} size="lg">
      <DialogForm onSubmit={(e) => (e.preventDefault(), submit())}>
        <Field
          label={t("project.name")}
          value={name}
          onChange={(v) => {
            form.current.named = true
            setName(v)
          }}
          autoFocus
        />
        <DialogForm.Group>
          <span className="zr-field-label">{t("project.where")}</span>
          <Segmented
            label={t("project.where")}
            value={where}
            onChange={(id) => {
              const next = id as Where
              setWhere(next)
              setBrowsing(false)
              setError(undefined)
              follow({ where: next, folder, repo })
            }}
            options={[
              { id: "none", label: t("project.whereNone") },
              { id: "folder", label: t("project.whereFolder") },
              { id: "repo", label: t("project.whereRepo") }
            ]}
          />
        </DialogForm.Group>
        {where === "none" && <p className="zr-field-hint">{t("project.whereNoneHint")}</p>}
        {where === "folder" && (
          <>
            <DialogForm.Row>
              <Field label={web ? t("project.pathLabelServer") : t("project.pathLabel")} placeholder={t("project.pathPlaceholder")} value={folder} onChange={(v) => (setFolder(v), follow({ where, folder: v, repo }))} />
              {browse}
            </DialogForm.Row>
            {web && <p className="zr-field-hint">{t("project.pathServerHint")}</p>}
            {browsing && <FolderBrowser start={folder} onPick={(dir) => (setFolder(dir), follow({ where, folder: dir, repo }), setBrowsing(false))} />}
          </>
        )}
        {where === "repo" && (
          <>
            <Field label={t("project.repository")} placeholder={t("project.repositoryPlaceholder")} value={repo} onChange={(v) => (setRepo(v), follow({ where, folder, repo: v }))} />
            <DialogForm.Row>
              <Field label={t("project.cloneInto")} placeholder={t("project.cloneIntoPlaceholder", { name: "app" })} value={cloneInto} onChange={setCloneInto} />
              {browse}
            </DialogForm.Row>
            {browsing && <FolderBrowser onPick={(dir) => (setCloneInto(dir), setBrowsing(false))} />}
          </>
        )}
        {error && <Note tone="danger">{error}</Note>}
        <div className="zr-dialog-actions">
          <Button variant="ghost" isDisabled={busy} onPress={onClose}>{t("common.cancel")}</Button>
          <Button variant="primary" type="submit" isDisabled={busy}>{busy && where === "repo" ? t("project.cloning") : t("project.add")}</Button>
        </div>
      </DialogForm>
    </Dialog>
  )
}
