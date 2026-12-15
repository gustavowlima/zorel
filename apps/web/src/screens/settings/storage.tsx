// Settings › Storage (GPUI storage.rs): how much Zorel's data folder takes on this computer, split by what it holds (one
// bar split into parts, its legend under it), by project, the largest chats, and what can be cleaned up safely; then moving
// the workspace to another computer (export one file; import replaces this workspace at the next start, the current one
// kept as a backup). Measured on open and on demand; cleanups ask first.
import { formatAge, formatBytes, formatPercent, t, type MessageKey } from "@zorel/i18n"
import { Button, ConfirmDialog, ProgressMeter, Note, SettingRow, SettingsGroup } from "@zorel/ui"
import { Folder, CommentIcon, Refresh } from "@zorel/icons"
import { useCallback, useEffect, useState } from "react"
import { useNavigate } from "react-router"
import { engine } from "../../engine.ts"
import { Failed, Loading } from "../../components/loaded"
import { ArtifactStorageSettings } from "./artifact-storage.tsx"
import { Hint, SetStack, logFailure } from "./parts.tsx"
import { shell } from "./shell.ts"
import type { ImportState, StorageReport } from "./types.ts"

/** Each part's colour, in a fixed order: the chart series; "other" stays neutral. */
const CATEGORY_COLOUR: Record<string, string> = {
  workspaces: "var(--color-series-1)", attachments: "var(--color-series-2)", history: "var(--color-series-3)", backups: "var(--color-series-4)",
  runs: "var(--color-series-5)", accounts: "var(--color-series-7)", browser: "var(--color-series-6)"
}
const colourOf = (id: string) => CATEGORY_COLOUR[id] ?? "var(--color-text-dim)"

/** The parts with something in them, in the report's order. */
const partsOf = (report: Pick<StorageReport, "categories">) => report.categories.filter((c) => c.bytes > 0)
/** A share of the whole (0 when the whole is empty). */
const shareOf = (bytes: number, total: number) => (total > 0 ? bytes / total : 0)
const freeableOf = (report: Pick<StorageReport, "cleanup">) => report.cleanup.reduce((sum, c) => sum + c.bytes, 0)

type Load = { kind: "loading" } | { kind: "failed"; message: string } | { kind: "ready"; report: StorageReport; import: ImportState | null }

export default function Storage() {
  const [load, setLoad] = useState<Load>({ kind: "loading" })
  const [measuring, setMeasuring] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  const [cleaning, setCleaning] = useState<"backups" | "orphans" | null>(null)
  const [confirmImport, setConfirmImport] = useState(false)
  const navigate = useNavigate()

  const measure = useCallback(() => {
    setMeasuring(true)
    Promise.all([engine.settings.storage(), engine.settings.importState().catch((): null => null)])
      .then(([report, imported]) => setLoad({ kind: "ready", report, import: imported }))
      .catch((e: Error) => setLoad({ kind: "failed", message: e.message }))
      .finally(() => setMeasuring(false))
  }, [])
  useEffect(measure, [measure])

  if (load.kind === "loading") return <Loading />
  if (load.kind === "failed") return <Failed detail={load.message} onRetry={measure} />
  const { report } = load
  const parts = partsOf(report)
  const now = Date.now()
  const measured = [measuring ? t("storage.measuring") : t("storage.measured", { age: formatAge(report.measuredAt, now) }), report.free !== null ? t("storage.free", { size: formatBytes(report.free) }) : null].filter(Boolean).join(" · ")
  const freeable = freeableOf(report)
  const largest = Math.max(1, report.chats[0]?.bytes ?? 1)

  const clean = async (id: "backups" | "orphans") => {
    setCleaning(null)
    try {
      const next = await engine.settings.cleanStorage(id)
      setLoad({ kind: "ready", report: next, import: load.import })
    } catch (e) {
      console.error("storage: clean", e)
      setFailed(t("storage.cleanFailed", { name: t(`storage.cleanups.${id}`).toLowerCase() }))
    }
  }
  const exportWorkspace = () => {
    setFailed(null)
    shell.exportWorkspace().catch((e) => {
      logFailure("storage: export")(e)
      setFailed(t("common.loadFailed"))
    })
  }
  const importWorkspace = async () => {
    setConfirmImport(false)
    setFailed(null)
    try {
      const answer = await shell.importWorkspace()
      if (answer.status === "notAnExport") setFailed(t("storage.move.notAnExport"))
      else if (answer.status === "staged") setLoad({ kind: "ready", report, import: { pending: true, projects: answer.projects, chats: answer.chats } })
    } catch (e) {
      logFailure("storage: import")(e)
      setFailed(t("common.loadFailed"))
    }
  }
  const cancelImport = () => engine.settings.cancelImport().then(() => setLoad({ kind: "ready", report, import: { pending: false } })).catch(logFailure("storage: cancel import"))

  const pending = load.import?.pending === true
  const importHint = pending
    ? load.import?.projects !== undefined ? t("storage.move.pending", { count: load.import.projects, chats: load.import.chats ?? 0 }) : t("storage.move.pendingShort")
    : t("storage.move.importHint")

  return (
    <SetStack>
      {failed && <Note tone="danger">{failed}</Note>}
      <section className="flex flex-col gap-3 rounded-card border border-border bg-surface px-5.5 py-5">
        <div className="flex items-start justify-between">
          <div>
            <Hint>{t("storage.onThisComputer")}</Hint>
            <div className="text-display leading-display font-bold tracking-tight tabular-nums">{formatBytes(report.total)}</div>
            <Hint>{measured}</Hint>
          </div>
          <Button variant="secondary" size="sm" isDisabled={measuring} onPress={measure}><Refresh size={16} aria-hidden />{t("storage.measure")}</Button>
        </div>
        <div className="flex h-3 gap-0.5 overflow-hidden rounded-tag" role="img" aria-label={t("storage.onThisComputer")}>
          {parts.map((p) => <span key={p.id} className="basis-0" style={{ flexGrow: p.bytes, background: colourOf(p.id) }} />)}
        </div>
        <ul className="m-0 grid list-none grid-cols-2 gap-x-6 gap-y-1.5 p-0">
          {parts.map((p) => (
            <li key={p.id} className="flex items-center gap-2 text-body-xs text-fg-secondary">
              <i className="size-2 flex-none rounded-full" style={{ background: colourOf(p.id) }} aria-hidden />
              <span className="min-w-0 flex-1 truncate">{p.id === "other" ? `${t("storage.categories.other")} · ${t("storage.otherShort")}` : t(`storage.categories.${p.id}` as MessageKey)}</span>
              <b className="font-semibold text-fg">{formatBytes(p.bytes)}</b>
            </li>
          ))}
        </ul>
      </section>
      {report.projects.length > 0 && (
        <SettingsGroup title={t("storage.projects")}>
          {report.projects.map((p) => (
            <SettingRow key={p.id} lead={p.id ? <Folder size={16} aria-hidden /> : <CommentIcon size={16} aria-hidden />} title={p.name} hint={t("storage.chatsIn", { count: p.chats })}
              control={<ShareRow share={shareOf(p.bytes, report.total)} label={p.name} note={`${formatBytes(p.bytes)} · ${formatPercent(shareOf(p.bytes, report.total))}`} />} />
          ))}
        </SettingsGroup>
      )}
      {report.chats.length > 0 && (
        <SettingsGroup title={t("storage.largestChats")}>
          {report.chats.map((c) => {
            const project = report.projects.find((p) => p.id === c.projectId)?.name ?? t("storage.noProject")
            return (
              <SettingRow key={c.id} lead={<CommentIcon size={16} aria-hidden />} title={<button type="button" className="cursor-pointer border-0 bg-transparent p-0 text-left font-medium [font:inherit] hover:underline" onClick={() => navigate(`/chat/${c.id}`)}>{c.title}</button>}
                hint={`${t("storage.files", { count: c.files })} · ${t("storage.messages", { count: c.messages })}`}
                control={<ShareRow share={c.bytes / largest} label={c.title} note={`${formatBytes(c.bytes)} · ${project}`} />} />
            )
          })}
        </SettingsGroup>
      )}
      <SettingsGroup title={t("storage.cleanUp")} hint={freeable > 0 ? t("storage.canFreeNote", { size: formatBytes(freeable) }) : undefined}>
        {report.cleanup.map((c) => {
          const name = t(`storage.cleanups.${c.id}`)
          return (
            <SettingRow key={c.id} title={`${name} · ${formatBytes(c.bytes)}`} hint={t(`storage.cleanups.${c.id}Hint`)}
              control={<Button variant="secondary" size="sm" isDisabled={c.bytes === 0} aria-label={`${t("storage.clean")}: ${name}`} onPress={() => setCleaning(c.id)}>{t("storage.clean")}</Button>} />
          )
        })}
      </SettingsGroup>
      <SettingsGroup title={t("storage.move.title")}>
        <SettingRow title={t("storage.move.export")} hint={t("storage.move.exportHint")} control={<Button variant="secondary" size="sm" onPress={exportWorkspace}>{t("storage.move.exportAction")}</Button>} />
        <SettingRow title={t("storage.move.import")} hint={importHint}
          control={<>{pending && <Button variant="ghost" size="sm" onPress={() => void cancelImport()}>{t("storage.move.cancel")}</Button>}<Button variant="secondary" size="sm" onPress={() => setConfirmImport(true)}>{t("storage.move.importAction")}</Button></>} />
      </SettingsGroup>
      <ArtifactStorageSettings />
      <ConfirmDialog isOpen={cleaning !== null} title={t("storage.confirmTitle", { name: cleaning ? t(`storage.cleanups.${cleaning}`).toLowerCase() : "" })}
        body={t("storage.confirmBody", { size: formatBytes(report.cleanup.find((c) => c.id === cleaning)?.bytes ?? 0) })} action={t("storage.clean")} cancel={t("common.cancel")}
        onCancel={() => setCleaning(null)} onConfirm={() => cleaning && void clean(cleaning)} />
      <ConfirmDialog isOpen={confirmImport} title={t("storage.move.confirmTitle")} body={t("storage.move.confirmBody", { name: t("storage.move.import") })} action={t("storage.move.confirm")} cancel={t("common.cancel")}
        onCancel={() => setConfirmImport(false)} onConfirm={() => void importWorkspace()} />
    </SetStack>
  )
}

/** A row's share as a meter with its note beside it. */
function ShareRow({ share, label, note }: { share: number; label: string; note: string }) {
  return (
    <div className="flex w-50 flex-col gap-1 text-right text-small text-fg-muted">
      <ProgressMeter kind="share" share={share} label={label} />
      <span>{note}</span>
    </div>
  )
}
