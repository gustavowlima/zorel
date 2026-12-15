// "Move to…": the folder tree as one radio group (arrows move, Space picks), the top level first. A row the server would
// refuse (where it already is, inside the folder being moved, too deep) is disabled by `pickerRows`.
import type { ArtifactFolder } from "@zorel/client"
import { Button, Dialog, DialogActions, DialogForm } from "@zorel/ui"
import { t } from "@zorel/i18n"
import { useState } from "react"
import { type Moving, pickerRows, rootIsTarget } from "./folder-rules"
import { m } from "./messages"

const ROOT = "__root"
const ROW = "flex cursor-default items-center gap-2 rounded-item py-1.5 pr-3 text-body-sm text-fg hover:bg-hover has-[:checked]:bg-select has-[:checked]:inset-ring-1 has-[:checked]:inset-ring-select-line has-[:disabled]:text-fg-dim has-[:disabled]:hover:bg-transparent has-[:focus-visible]:bg-hover"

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
  const option = (value: string, label: string, depth: number, disabled: boolean) => (
    <label key={value} className={ROW} style={{ paddingInlineStart: `calc(var(--spacing) * ${depth * 4 + 2})` }}>
      <input type="radio" name="folder-target" className="sr-only" value={value} disabled={disabled} checked={chosen === value} onChange={() => setChosen(value)} />
      <span className="truncate">{label}</span>
    </label>
  )
  return (
    <Dialog title={title} isOpen onClose={onCancel} size="sm">
      <DialogForm onSubmit={(event) => { event.preventDefault(); if (chosen !== undefined) onPick(chosen === ROOT ? null : chosen) }}>
        <div role="radiogroup" aria-label={m("moveTree")} className="flex max-h-80 flex-col gap-0.5 overflow-auto rounded-card border border-border bg-surface p-1">
          {option(ROOT, m("moveRoot"), 0, !rootIsTarget(currentParentId))}
          {rows.map((row) => option(row.folder.id, row.folder.name, row.depth, row.disabled))}
        </div>
        {rows.length === 0 && <p className="m-0 text-small text-fg-muted">{m("moveEmpty")}</p>}
        {error && <p role="alert" className="m-0 text-small text-danger">{error}</p>}
        <DialogActions>
          <Button variant="ghost" onPress={onCancel}>{t("common.cancel")}</Button>
          <Button variant="primary" type="submit" isDisabled={chosen === undefined}>{m("moveHere")}</Button>
        </DialogActions>
      </DialogForm>
    </Dialog>
  )
}
