// The history drawer of an artifact: the shared drawer with one row per saved version and the actions on the selected one.
// The selected old version's diff against the one before it is in the drawer's diff slot (editable kinds).
import type { ArtifactMeta, ArtifactVersion } from "@zorel/client"
import { t } from "@zorel/i18n"
import { Button, Dialog, Field, VersionHistoryDrawer } from "@zorel/ui"
import { useMemo, useState } from "react"
import { engine } from "../../engine"
import { m } from "./messages"
import { isEditable } from "./artifact-body"
import { VersionDiff } from "./version-diff"
import { versionRows } from "./version-rows"
import type { Who } from "./use-who"

interface Props {
  artifact: ArtifactMeta
  versions: readonly ArtifactVersion[]
  /** The version shown in the body, or null for the current one. */
  selected: number | null
  whoOf: (kind: "person" | "agent", id: string) => Who
  onSelect: (n: number | null) => void
  onClose: () => void
  /** A version was restored or copied (the list reloads on its own; this is for the caller's view state). */
  onDone: () => void
}

export function VersionDrawer({ artifact, versions, selected, whoOf, onSelect, onClose, onDone }: Props) {
  const rows = useMemo(() => versionRows(versions, whoOf), [versions, whoOf])
  const [naming, setNaming] = useState(false)
  const [name, setName] = useState("")
  const [error, setError] = useState<string | undefined>()
  const newest = Math.max(0, ...versions.map((v) => v.n))
  const n = selected ?? newest
  const canEdit = artifact.access === "edit"
  const run = (work: () => Promise<unknown>, done: () => void) => work().then(done, (e: Error) => setError(e.message))
  const chosen = versions.find((v) => v.n === n)

  return (
    <>
      <VersionHistoryDrawer
        title={m("history")}
        label={m("history")}
        closeLabel={m("historyClose")}
        resizeLabel={m("historyResize")}
        rows={rows}
        selectedId={String(n)}
        onSelect={(id) => onSelect(Number(id) === newest ? null : Number(id))}
        currentLabel={m("current")}
        namedLabel={m("named")}
        onClose={onClose}
        diff={selected !== null && isEditable(artifact.kind) ? <VersionDiff key={`${artifact.id}:${selected}`} artifact={artifact} versions={versions} n={selected} /> : undefined}
        footer={
          <div className="ash-foot">
            {error && <p role="alert" className="ash-error">{error}</p>}
            <Button variant="primary" size="sm" isDisabled={!canEdit || n === newest} onPress={() => run(() => engine.artifacts.restoreVersion(artifact.id, n), () => onSelect(null))}>
              {m("restore")}
            </Button>
            <Button size="sm" isDisabled={!canEdit} onPress={() => { setName(chosen?.name ?? ""); setNaming(true) }}>{m("nameVersion")}</Button>
            <Button size="sm" isDisabled={!canEdit} onPress={() => run(() => engine.artifacts.copyVersion(artifact.id, n, m("copyOf", { title: artifact.title })), () => onDone())}>{m("makeCopy")}</Button>
          </div>
        }
      />
      <Dialog title={m("nameVersion")} isOpen={naming} onClose={() => setNaming(false)} width={420}>
        <form
          className="ash-form"
          onSubmit={(event) => {
            event.preventDefault()
            void run(() => engine.artifacts.nameVersion(artifact.id, n, name.trim() || null), () => setNaming(false))
          }}
        >
          <Field label={m("nameLabel")} value={name} onChange={setName} autoFocus />
          <div className="zr-dialog-actions">
            <Button variant="ghost" onPress={() => setNaming(false)}>{t("common.cancel")}</Button>
            <Button variant="primary" type="submit">{t("common.save")}</Button>
          </div>
        </form>
      </Dialog>
    </>
  )
}
