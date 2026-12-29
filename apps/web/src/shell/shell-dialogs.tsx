// The sidebar's dialogs: rename a chat, add a project (GPUI chat_actions.rs and sidebar_actions.rs).
import { t } from "@zorel/i18n"
import { Button, Collapse, ConfirmDialog, cx, Dialog, Field, IconButton, Note, Skeleton } from "@zorel/ui"
import { ArrowUp, ChevronRight, FolderOpen, House } from "@zorel/icons"
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react"
import { engine } from "../engine"
import { DialogForm } from "./dialog-form"
import { follows, isAddress, matching, projectRequest, suggestedName } from "./project-form"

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
          <Button onPress={onClose}>{t("common.cancel")}</Button>
          <Button variant="primary" type="submit" isDisabled={!clean}>{t("common.save")}</Button>
        </div>
      </DialogForm>
    </Dialog>
  )
}

/** Asks, then deletes a chat; `onDelete` runs with the answer (the screen leaves a chat that is open). */
export function DeleteChatDialog({ chatId, onClose, onDelete }: { chatId: string; onClose: () => void; onDelete: () => void }) {
  return (
    <ConfirmDialog
      title={t("chat.deleteTitle")}
      body={t("chat.deleteBody")}
      action={t("common.delete")}
      cancel={t("common.cancel")}
      isOpen
      onCancel={onClose}
      onConfirm={() => {
        onClose()
        onDelete()
        engine.workspaces.removeChat(chatId).catch((e: unknown) => console.warn("the chat was not deleted", e))
      }}
    />
  )
}

/** The same for a project; its chats go with it. */
export function DeleteProjectDialog({ project, onClose, onDelete }: { project: { id: string; name: string }; onClose: () => void; onDelete: () => void }) {
  return (
    <ConfirmDialog
      title={t("project.deleteTitle", { name: project.name })}
      body={t("project.deleteBody")}
      action={t("project.deleteAction")}
      cancel={t("common.cancel")}
      isOpen
      onCancel={onClose}
      onConfirm={() => {
        onClose()
        onDelete()
        engine.workspaces.removeProject(project.id).catch((e: unknown) => console.warn("the project was not deleted", e))
      }}
    />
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

type Repositories = Awaited<ReturnType<typeof engine.workspaces.repositories>>
const ConnectGitHub = lazy(() => import("./connect-github"))
const reasonText = (reason: string) => t(`workspace.invalid.${reason}` as "workspace.invalid.missing")

/** Add project: a name, and the repository it works on when there is one. Its folder is Zorel's to choose, unless the person says. */
export function NewProjectDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (projectId: string) => void }) {
  const [name, setName] = useState("")
  const [repo, setRepo] = useState("")
  const [folder, setFolder] = useState("")
  const [browsing, setBrowsing] = useState(false)
  const [advanced, setAdvanced] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [github, setGithub] = useState<Repositories>()
  const [refused, setRefused] = useState<string>() // why GitHub didn't give the list
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  // The name follows the repository or folder until the person types one.
  const form = useRef({ named: false, applied: "" })

  const load = useCallback(() => {
    setRefused(undefined)
    engine.workspaces.repositories().then(setGithub, (e: unknown) => {
      console.warn("repositories", e)
      setGithub(undefined)
      setRefused(engine.workspaces.refusalOf(e, reasonText))
    })
  }, [])
  useEffect(load, [load])
  // The engine runs on this computer: its folders are the person's own. On a server they are out of sight, so they wait under Advanced.
  const own = github?.git === "own"

  const follow = (next: { folder: string; repo: string }) => {
    const suggested = suggestedName(next.folder, next.repo)
    if (!follows(form.current, suggested)) return
    form.current.applied = suggested
    setName(suggested)
  }
  const pickRepo = (v: string) => (setRepo(v), setError(undefined), follow({ folder, repo: v }))
  const pickFolder = (v: string) => (setFolder(v), setError(undefined), follow({ folder: v, repo }))

  const submit = () => {
    const request = projectRequest({ name, repo, folder })
    if ("missing" in request) {
      if (request.missing === "repository") setError(t("project.needsRepository"))
      return
    }
    setBusy(true)
    setError(undefined)
    engine.workspaces.createProject(request.body).then(
      (project) => onCreated(project.id),
      (e: unknown) => {
        setBusy(false)
        setError(engine.workspaces.refusalOf(e, reasonText))
      }
    )
  }

  const found = matching(github?.repositories ?? [], repo)
  const place = (
    <DialogForm.Group>
      <DialogForm.Row>
        <Field label={own ? t("project.pathLabel") : t("project.pathLabelServer")} placeholder={t("project.pathPlaceholder")} value={folder} onChange={pickFolder} />
        <IconButton icon={FolderOpen} label={t("project.browse")} variant="secondary" onPress={() => setBrowsing((b) => !b)} />
      </DialogForm.Row>
      <p className="zr-field-hint m-0">{repo.trim() === "" ? t("project.pathEmpty") : t("project.pathClone")}</p>
      {browsing && <FolderBrowser start={folder} onPick={(dir) => (pickFolder(dir), setBrowsing(false))} />}
    </DialogForm.Group>
  )
  // In place of the form, which keeps what was typed.
  if (connecting)
    return (
      <Suspense fallback={null}>
        <ConnectGitHub onClose={() => setConnecting(false)} onLeave={onClose} onConnected={() => (setConnecting(false), setError(undefined), load())} onFailed={() => (setConnecting(false), setRefused(t("connectors.failed")))} />
      </Suspense>
    )
  return (
    <Dialog title={t("project.addTitle")} isOpen onClose={busy ? () => {} : onClose} size="lg">
      <DialogForm onSubmit={(e) => (e.preventDefault(), submit())}>
        <Field
          label={t("project.name")}
          value={name}
          onChange={(v) => {
            form.current.named = v !== ""
            setName(v)
          }}
          autoFocus
        />
        <DialogForm.Group>
          <Field label={t("project.repository")} placeholder={github?.git === "ready" ? t("project.repositorySearch") : t("project.repositoryPlaceholder")} value={repo} onChange={pickRepo} />
          {found.length > 0 && (
            <ul className="m-0 max-h-44 list-none overflow-y-auto rounded-card border border-border bg-surface p-1" aria-label={t("project.repositories")}>
              {found.map((r) => (
                <li key={r.url}>
                  <Button variant="ghost" className="w-full justify-start" onPress={() => pickRepo(r.url)}>
                    <span className="min-w-0 truncate">{r.name}</span>
                    {r.private && <span className="ml-auto flex-none text-label text-fg-muted">{t("project.private")}</span>}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {github?.git === "ready" && found.length === 0 && repo.trim() !== "" && !isAddress(repo) && <p className="zr-field-hint m-0">{t("project.noRepository")}</p>}
          {refused && <Note tone="danger">{refused}</Note>}
          {(github?.git === "connect" || refused) && (
            <div className="flex items-center gap-3">
              <p className="zr-field-hint m-0 flex-1">{t("project.connectHint")}</p>
              <Button size="sm" onPress={() => setConnecting(true)}>{t("connectors.connectTitle", { name: "GitHub" })}</Button>
            </div>
          )}
        </DialogForm.Group>
        {own ? (
          place
        ) : (
          <div>
            <Button variant="ghost" size="sm" className="-ml-3" aria-expanded={advanced} onPress={() => setAdvanced(!advanced)}>
              <ChevronRight size={16} aria-hidden className={cx("transition-transform", advanced && "rotate-90")} />
              {t("appearance.advanced")}
            </Button>
            <Collapse open={advanced}>
              <div className="pt-2">{place}</div>
            </Collapse>
          </div>
        )}
        {error && <Note tone="danger">{error}</Note>}
        <div className="zr-dialog-actions">
          <Button isDisabled={busy} onPress={onClose}>{t("common.cancel")}</Button>
          <Button variant="primary" type="submit" isDisabled={busy || name.trim() === ""}>{busy && repo.trim() !== "" ? t("project.cloning") : t("project.add")}</Button>
        </div>
      </DialogForm>
    </Dialog>
  )
}
