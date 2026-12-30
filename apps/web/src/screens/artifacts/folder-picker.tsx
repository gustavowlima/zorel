// "Move to…": the folder tree as one radio group (arrows move, Space picks), the top level first. The rows lie on the dialog itself,
// as a CheckList's do. Where it already is says so; a row the server would refuse (inside the folder being moved, too deep) is dimmed.
import type { ArtifactFolder } from "@zorel/client"
import { Check, Folder, Layers, Lock, type ZIcon } from "@zorel/icons"
import { Button, Dialog, DialogActions, DialogForm } from "@zorel/ui"
import { t } from "@zorel/i18n"
import { useState } from "react"
import { type Moving, pickerRows, rootIsTarget } from "./folder-rules"
import { m } from "./messages"

const ROOT = "__root"
const ROW = "flex min-h-11 flex-none cursor-default items-center gap-3 rounded-control pr-3 text-body leading-body font-medium text-fg transition-colors duration-(--dur-fast) hover:bg-hover has-[:checked]:bg-select has-[:disabled]:text-fg-muted has-[:disabled]:hover:bg-transparent has-[:focus-visible]:bg-hover motion-reduce:transition-none"

interface Props {
  title: string
  folders: readonly ArtifactFolder[]
  moving: Moving
  /** The folder it is in now (null: the top level); that row cannot be picked. */
  currentParentId: string | null
  /** The chosen folder id, null for the top level. */
  onPick: (folderId: string | null) => void
  onCancel: () => void
  /** The server's refusal of the last pick, shown under the list. */
  error?: string
}

export function FolderPicker({ title, folders, moving, currentParentId, onPick, onCancel, error }: Props) {
  const [chosen, setChosen] = useState<string | undefined>()
  const rows = pickerRows(folders, moving, currentParentId)
  const option = (value: string, label: string, Icon: ZIcon, depth: number, disabled: boolean, here: boolean) => (
    <label key={value} className={ROW} style={{ paddingInlineStart: `calc(var(--spacing) * ${depth * 5 + 2.5})` }}>
      <input type="radio" name="folder-target" aria-label={label} className="sr-only" value={value} disabled={disabled} checked={chosen === value} onChange={() => setChosen(value)} />
      <Icon size={18} aria-hidden className="flex-none text-fg-muted" />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {here && <span className="flex-none text-small font-normal text-fg-muted">{m("moveCurrent")}</span>}
      {chosen === value && <Check size={16} aria-hidden className="flex-none" />}
    </label>
  )
  return (
    <Dialog title={title} isOpen onClose={onCancel} size="sm">
      <DialogForm onSubmit={(event) => { event.preventDefault(); if (chosen !== undefined) onPick(chosen === ROOT ? null : chosen) }}>
        <div role="radiogroup" aria-label={m("moveTree")} className="-mx-2.5 flex max-h-80 flex-col gap-0.5 overflow-y-auto overscroll-contain">
          {option(ROOT, t("nav.artifacts"), Layers, 0, !rootIsTarget(currentParentId), currentParentId === null)}
          {rows.map((row) => option(row.folder.id, row.folder.name, row.folder.access === "none" ? Lock : Folder, row.depth, row.disabled, row.folder.id === currentParentId))}
        </div>
        {rows.length === 0 && <p className="m-0 text-small text-fg-muted">{m("moveEmpty")}</p>}
        {error && <p role="alert" className="m-0 text-small text-danger">{error}</p>}
        <DialogActions>
          <Button onPress={onCancel}>{t("common.cancel")}</Button>
          <Button variant="primary" type="submit" isDisabled={chosen === undefined}>{m("move")}</Button>
        </DialogActions>
      </DialogForm>
    </Dialog>
  )
}
