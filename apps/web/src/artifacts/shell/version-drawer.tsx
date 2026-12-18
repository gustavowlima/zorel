// The history drawer of an artifact: the shared drawer with one row per saved version and the actions on the selected one.
// The selected old version's diff against the one before it is in the drawer's diff slot (editable kinds).
import type { ArtifactMeta, ArtifactVersion } from "@zorel/client"
import { formatDate, formatTime, t } from "@zorel/i18n"
import { Button, ConfirmDialog, PromptDialog, VersionHistoryDrawer } from "@zorel/ui"
import { useMemo, useState } from "react"
import { engine } from "../../engine"
import { useOpenCopy } from "./copy-toast"
import { m } from "./messages"
import { ShareError } from "./share-parts"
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
  const openCopy = useOpenCopy(artifact)
  const rows = useMemo(() => versionRows(versions, whoOf), [versions, whoOf])
  const [naming, setNaming] = useState(false)
  const [restoring, setRestoring] = useState(false)
  const [error, setError] = useState<string | undefined>()
  const newest = Math.max(0, ...versions.map((v) => v.n))
  const n = selected ?? newest
  const canEdit = artifact.access === "edit"
  const run = (work: () => Promise<unknown>, done: () => void) => work().then(done, (e: Error) => setError(e.message))
  const chosen = versions.find((v) => v.n === n)
  // Why Restore is off, said in words (the button's title and a line under it), not left to guess.
  const whyNot = !canEdit ? m("restoreWhyView") : n === newest ? m("restoreWhyCurrent") : undefined
  const author = chosen && whoOf(chosen.authorType, chosen.authorId).name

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
          <div className="flex flex-wrap items-center gap-2">
            {error && <ShareError>{error}</ShareError>}
            {chosen && <p className="m-0 w-full text-small text-fg-muted">{m("versionMeta", { author: author ?? "", date: formatDate(chosen.createdAt), time: formatTime(chosen.createdAt) })}</p>}
            <span title={whyNot} className="inline-flex">
              <Button variant="primary" size="sm" isDisabled={whyNot !== undefined} aria-describedby={whyNot ? "restore-why" : undefined} onPress={() => setRestoring(true)}>
                {m("restore")}
              </Button>
            </span>
            {whyNot && <p id="restore-why" className="m-0 w-full text-small text-fg-dim">{whyNot}</p>}
            <Button size="sm" isDisabled={!canEdit} onPress={() => setNaming(true)}>{m("nameVersion")}</Button>
            <Button size="sm" isDisabled={!canEdit} onPress={() => run(() => openCopy(n), onDone)}>{m("makeCopy")}</Button>
          </div>
        }
      />
      <ConfirmDialog
        isOpen={restoring}
        title={m("restoreConfirmTitle")}
        body={m("restoreConfirmBody")}
        action={m("restoreConfirm")}
        cancel={t("common.cancel")}
        onCancel={() => setRestoring(false)}
        onConfirm={() => { setRestoring(false); void run(() => engine.artifacts.restoreVersion(artifact.id, n), () => onSelect(null)) }}
      />
      {naming && (
        <PromptDialog
          title={m("nameVersion")}
          label={m("nameLabel")}
          initial={chosen?.name ?? ""}
          confirm={t("common.save")}
          cancel={t("common.cancel")}
          isOpen
          onCancel={() => setNaming(false)}
          onSubmit={(text) => void run(() => engine.artifacts.nameVersion(artifact.id, n, text || null), () => setNaming(false))}
        />
      )}
    </>
  )
}
