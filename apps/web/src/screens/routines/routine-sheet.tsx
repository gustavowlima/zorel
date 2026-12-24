// A routine at a glance (opened from the week): whose it is and when it runs (and on/off), the run that was pressed, what
// you can do with it (run now, its steps, its chat), and its runs, 50 at a time, which the person can clear.
import { AgentFace, Button, Dialog, Switch, cx } from "@zorel/ui"
import { t } from "@zorel/i18n"
import { useCallback, useEffect, useState } from "react"
import { useNavigate } from "react-router"
import { VirtualRows } from "../../components/virtual-rows"
import { engine } from "../../engine"
import { agentLook, agentName, type Around, type Run } from "./data"
import { RunRow } from "./run-row"
import { CARD, Heading, Lines, Problem, Stack } from "./parts"
import { whenOf } from "./routine-text"

/** A run row's height before it is measured. */
const RUN_ROW_PX = 48

/** The runs the engine gives a page of (a shorter page is the last one). */
const PAGE = 50

/** Where pressing a run leads: its steps (a flow run), or the reply in its chat; none for a run that has neither. */
function runTarget(run: Run, routine: { id: string; chatId: string }): string | undefined {
  if (run.version !== undefined && run.version !== null) return `/routines/${routine.id}/runs/${run.id}`
  return run.messageId ? `/chat/${routine.chatId}?at=${encodeURIComponent(run.messageId)}` : undefined
}

export function RoutineSheet({ around, routineId, runId, error, onClose, onRun, onToggle }: { around: Around; routineId: string | null; runId?: string; error: string | null; onClose: () => void; onRun: (id: string) => void; onToggle: (id: string, on: boolean) => void }) {
  const go = useNavigate()
  const r = around.routines.find((x) => x.id === routineId)
  const [runs, setRuns] = useState<Run[] | null>(null)
  const [more, setMore] = useState(false)
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)

  useEffect(() => {
    setRuns(null); setConfirm(false); setFailed(null)
    if (!routineId) return
    let live = true
    engine.routines.history(routineId).then(
      (first) => { if (live) { setRuns([...first]); setMore(first.length >= PAGE) } },
      (e: unknown) => { console.error("routine history:", e); if (live) { setRuns([]); setFailed(t("common.loadFailed")) } }
    )
    return () => { live = false }
  }, [routineId])

  const loadMore = useCallback(async () => {
    const last = runs?.at(-1)
    if (!routineId || !last || busy) return
    setBusy(true)
    try {
      const older = await engine.routines.history(routineId, last.createdAt)
      setRuns((cur) => [...(cur ?? []), ...older])
      setMore(older.length >= PAGE)
    } catch (e) { console.error("routine history:", e); setFailed(t("common.loadFailed")) } finally { setBusy(false) }
  }, [routineId, runs, busy])

  const clear = async () => {
    if (!routineId) return
    setConfirm(false); setBusy(true)
    try { await engine.routines.clearHistory(routineId); setRuns([]); setMore(false) } catch (e) { console.error("clearing a routine's history:", e); setFailed(t("routines.runs.clearFailed")) } finally { setBusy(false) }
  }

  if (!r) return <Dialog title="" isOpen={false} onClose={onClose}>{null}</Dialog>
  const now = Date.now()
  const agent = agentName(around.agents, r.agentId)
  const open = (run: Run) => { const to = runTarget(run, r); return to ? () => { onClose(); go(to) } : undefined }
  const pressed = runs?.find((x) => x.id === runId)
  return (
    <Dialog title={r.name} isOpen onClose={onClose} size="lg">
      <div className="flex items-center gap-3">
        <AgentFace {...agentLook(around.agents, r.agentId)} size={32} />
        <Lines><Lines.Title>{agent}</Lines.Title><Lines.Sub>{whenOf(r, now, around.servers)}</Lines.Sub></Lines>
        <Switch isSelected={r.enabled} onChange={(on) => onToggle(r.id, on)} aria-label={t("routines.enabled", { name: r.name })}>{""}</Switch>
      </div>
      {pressed && (
        <section>
          <Heading as="h3">{t("routines.thisRun")}</Heading>
          <RunRow run={pressed} now={now} onOpen={open(pressed)} />
        </section>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" size="sm" onPress={() => onRun(r.id)}>{t("routines.runNow")}</Button>
        <Button variant="secondary" size="sm" onPress={() => { onClose(); go(`/routines/${r.id}`) }}>{t("flows.edit")}</Button>
        <Button variant="secondary" size="sm" onPress={() => { onClose(); go(`/chat/${r.chatId}`) }}>{t("routines.openChat")}</Button>
        <Button variant="ghost" size="sm" onPress={() => { onClose(); go(`/agents/${r.agentId}`) }}>{t("routines.openAgent", { name: agent })}</Button>
      </div>
      {(error ?? failed) && <Problem role="alert">{error ?? failed}</Problem>}
      <section>
        <Heading as="h3">{t("routines.history")}</Heading>
        {runs === null ? <p className="text-fg-muted" role="status">{t("common.loading")}</p> : runs.length === 0 ? <p className="text-fg-muted">{t("routines.runs.empty")}</p> : (
          <VirtualRows own list separated className={cx(CARD, "m-0 max-h-[40vh] list-none overflow-auto p-2")} rowClassName="border-t border-border first:border-t-0" items={runs} getKey={(run) => run.id} estimate={RUN_ROW_PX} render={(run) => <RunRow run={run} now={now} onOpen={open(run)} />} />
        )}
      </section>
      {confirm ? (
        <Stack>
          <p className="text-fg-muted">{t("routines.runs.clearBody")}</p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onPress={() => setConfirm(false)}>{t("common.cancel")}</Button>
            <Button variant="danger" size="sm" onPress={() => void clear()}>{t("routines.runs.clear")}</Button>
          </div>
        </Stack>
      ) : (
        <div className="flex items-center justify-between gap-3">
          <Button variant="ghost" size="sm" isDisabled={!runs?.length || busy} onPress={() => setConfirm(true)}>{t("routines.runs.clear")}</Button>
          {more && !busy && <Button variant="secondary" size="sm" onPress={() => void loadMore()}>{t("routines.runs.more")}</Button>}
        </div>
      )}
      <div className="flex justify-end gap-2"><Button variant="secondary" onPress={onClose}>{t("common.close")}</Button></div>
    </Dialog>
  )
}
