// Routines: the week first (an empty slot starts a routine), or the agenda list. New routine in the header.
import { read, write } from "../../platform/local-store"
import { Button, EmptyState, Segmented, Skeleton } from "@zorel/ui"
import { t } from "@zorel/i18n"
import { AlarmClock, Plus } from "lucide-react"
import { useState } from "react"
import { useNavigate } from "react-router"
import { engine } from "../../engine"
import { TopBar } from "../../shell/top-bar"
import { AgendaList } from "./agenda-list"
import { DeleteDialog, PauseToast, useRoutineActions } from "./actions"
import { useAround, type Routine } from "./data"
import { RoutineSheet } from "./routine-sheet"
import { WeekView } from "./week-view"

const VIEW = "zorel.routines.list"
const stored = (): boolean => read(VIEW) === "1"

export function RoutinesHome() {
  const go = useNavigate()
  const { state, reload } = useAround()
  const acts = useRoutineActions(reload)
  const [list, setList] = useState(stored)
  const [sheet, setSheet] = useState<{ id: string; run?: string } | null>(null)
  const [deleting, setDeleting] = useState<Routine | null>(null)
  const pick = (id: string) => { setList(id === "list"); write(VIEW, id === "list" ? "1" : "0") }

  const header = (
    <TopBar title={t("routines.title")}>
      <Segmented label={t("routines.view")} options={[{ id: "week", label: t("routines.week") }, { id: "list", label: t("routines.list") }]} value={list ? "list" : "week"} onChange={pick} />
      <Button variant="primary" size="sm" onPress={() => go("/routines/new")}><Plus size={16} aria-hidden />{t("routines.new")}</Button>
    </TopBar>
  )
  if (state.kind === "loading") return <section className="rt-page">{header}<Skeleton rows={4} label={t("common.loading")} /></section>
  if (state.kind === "failed") {
    return <section className="rt-page">{header}<div role="alert" className="rt-empty"><h2>{t("common.loadFailed")}</h2><p className="rt-muted">{t("common.loadFailedHint")}</p><Button variant="secondary" onPress={reload}>{t("common.retry")}</Button></div></section>
  }
  const around = state.data
  return (
    <section className="rt-page">
      {header}
      {list ? (
        around.routines.length === 0 ? (
          <EmptyState icon={AlarmClock} title={t("routines.emptyTitle")} hint={t("routines.emptyHint")} action={<Button variant="primary" size="sm" onPress={() => go("/routines/new")}><Plus size={16} aria-hidden />{t("routines.new")}</Button>} />
        ) : (
          <AgendaList around={around} error={acts.error} acts={{ run: (id) => void acts.run(id), toggle: (id, on) => void acts.toggle(id, on), history: (id) => setSheet({ id }), askDelete: setDeleting }} />
        )
      ) : (
        <WeekView around={around} error={acts.error} onSheet={(id, run) => setSheet({ id, run })} patch={(id, cron) => void engine.routines.update(id, { cron }).then(reload, (e: Error) => console.error("moving the schedule failed", e))} />
      )}
      <RoutineSheet around={around} routineId={sheet?.id ?? null} runId={sheet?.run} error={acts.error} onClose={() => setSheet(null)} onRun={(id) => void acts.run(id)} onToggle={(id, on) => void acts.toggle(id, on)} />
      <DeleteDialog routine={deleting} onClose={() => setDeleting(null)} onDelete={(id) => void acts.remove(id)} />
      {acts.undo && <PauseToast id={acts.undo} onUndo={(id) => { acts.dismissUndo(); void acts.toggle(id, true) }} />}
    </section>
  )
}
