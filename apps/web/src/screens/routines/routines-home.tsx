// Routines: the week first (an empty slot starts a routine), or the agenda list. New routine in the header.
import { read, write } from "../../platform/local-store"
import { Button, EmptyState, Page, Segmented, usePhone } from "@zorel/ui"
import { t } from "@zorel/i18n"
import { Plus } from "@zorel/icons"
import { useState } from "react"
import { useNavigate } from "react-router"
import { Failed, Loading } from "../../components/loaded"
import { engine } from "../../engine"
import { TopBar } from "../../shell/top-bar"
import { AgendaList } from "./agenda-list"
import { DeleteDialog, PauseToast, useRoutineActions } from "./actions"
import { useAround, type Routine } from "./data"
import { RoutineSheet } from "./routine-sheet"
import { RoutinePage } from "./parts"
import { Starter } from "./starter"
import { WeekView } from "./week-view"

const VIEW = "zorel.routines.list"
/** The week, or on a phone the list: seven days don't fit there. */
const stored = (phone: boolean): boolean => (read(VIEW) ?? (phone ? "1" : "0")) === "1"

export function RoutinesHome() {
  const go = useNavigate()
  const phone = usePhone()
  const { state, reload } = useAround()
  const acts = useRoutineActions(reload)
  const [list, setList] = useState(() => stored(phone))
  const [sheet, setSheet] = useState<{ id: string; run?: string } | null>(null)
  const [deleting, setDeleting] = useState<Routine | null>(null)
  const pick = (id: string) => { setList(id === "list"); write(VIEW, id === "list" ? "1" : "0") }

  const header = (
    <TopBar title={t("routines.title")}>
      <Segmented label={t("routines.view")} options={[{ id: "week", label: t("routines.week") }, { id: "list", label: t("routines.list") }]} value={list ? "list" : "week"} onChange={pick} />
      <Button variant="primary" onPress={() => go("/routines/new")}><Plus size={16} aria-hidden />{t("routines.new")}</Button>
    </TopBar>
  )
  // The list scrolls with the page; the week fills the sheet and scrolls inside.
  const frame = (content: React.ReactNode) =>
    list ? <>{header}{content}</> : <RoutinePage className="pt-4 not-phone:gap-0 not-phone:p-0">{header}{content}</RoutinePage>
  if (state.kind === "loading") return frame(<Loading />)
  if (state.kind === "failed") return frame(<Failed text={t("routines.loadFailed")} detail={state.message} onRetry={reload} />)
  const around = state.data
  return frame(
    <>
      {list ? (
        around.routines.length === 0 ? (
          <Page><EmptyState scene="agenda" title={t("routines.emptyTitle")} hint={t("routines.emptyHint")} action={<Button variant="secondary" onPress={() => go("/routines/new")}><Plus size={16} aria-hidden />{t("routines.new")}</Button>} /></Page>
        ) : (
          <AgendaList around={around} error={acts.error} acts={{ run: (id) => void acts.run(id), toggle: (id, on) => void acts.toggle(id, on), history: (id) => setSheet({ id }), askDelete: setDeleting }} />
        )
      ) : (
        <>
          {around.routines.length === 0 && <Starter />}
          <WeekView around={around} error={acts.error} onSheet={(id, run) => setSheet({ id, run })} patch={(id, cron) => void engine.routines.update(id, { cron }).then(reload, (e: Error) => console.error("moving the schedule failed", e))} />
        </>
      )}
      <RoutineSheet around={around} routineId={sheet?.id ?? null} runId={sheet?.run} error={acts.error} onClose={() => setSheet(null)} onRun={(id) => void acts.run(id)} onToggle={(id, on) => void acts.toggle(id, on)} />
      <DeleteDialog routine={deleting} onClose={() => setDeleting(null)} onDelete={(id) => void acts.remove(id)} />
      {acts.undo && <PauseToast id={acts.undo} onUndo={(id) => { acts.dismissUndo(); void acts.toggle(id, true) }} />}
    </>
  )
}
