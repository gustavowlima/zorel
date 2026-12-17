// The folder dialogs that carry sharing: the new-folder form (a name and who can open it, "Only me" by default) and the share
// dialog of an existing folder. Both reuse the artifact's share editor and dialog frame.
import type { ArtifactFolder, ArtifactShare } from "@zorel/client"
import { t } from "@zorel/i18n"
import { Button, Dialog, DialogActions, DialogForm, Field, Select } from "@zorel/ui"
import { Lock, Person } from "@zorel/icons"
import { useState } from "react"
import { engine } from "../../engine"
import { ShareEditor } from "../../artifacts/shell/share-editor"
import { ShareFrame } from "../../artifacts/shell/share-dialog"
import { m } from "./messages"

type Mode = "private" | "specific"
const NOBODY: ArtifactShare = { workspace: "none", agents: "none", rows: [] }

interface NewProps {
  /** The server's refusal of the last submit (the dialog stays open). */
  error?: string | undefined
  onSubmit: (name: string, share: ArtifactShare | undefined) => void
  onCancel: () => void
}

export function NewFolderDialog({ error, onSubmit, onCancel }: NewProps) {
  const [name, setName] = useState("")
  const [mode, setMode] = useState<Mode>("private")
  const [draft, setDraft] = useState<ArtifactShare>(NOBODY)
  return (
    <Dialog title={m("newFolderTitle")} isOpen onClose={onCancel} size="md">
      <DialogForm onSubmit={(event) => { event.preventDefault(); if (name.trim()) onSubmit(name.trim(), mode === "specific" ? draft : undefined) }}>
        <Field label={m("folderNameLabel")} value={name} onChange={setName} autoFocus validationBehavior="aria" {...(error !== undefined && { error })} />
        <Select
          label={m("permLabel")}
          options={[{ id: "private", label: m("permPrivate"), icon: Lock }, { id: "specific", label: m("permSpecific"), icon: Person }]}
          value={mode}
          onChange={(id) => setMode(id as Mode)}
          lead="icon"
        />
        {mode === "specific" && <ShareEditor draft={draft} onChange={setDraft} />}
        <DialogActions>
          <Button variant="ghost" onPress={onCancel}>{t("common.cancel")}</Button>
          <Button variant="primary" type="submit">{m("createFolder")}</Button>
        </DialogActions>
      </DialogForm>
    </Dialog>
  )
}

export function FolderShareDialog({ folder, onClose }: { folder: ArtifactFolder; onClose: () => void }) {
  return <ShareFrame title={m("shareFolderTitle", { name: folder.name })} load={() => engine.folders.share(folder.id)} save={(share) => engine.folders.setShare(folder.id, share)} onClose={onClose} />
}
