// A routine at a glance (opened from the week): whose it is and when it runs (and on/off), the run that was pressed, what
// you can do with it (run now, its steps, its chat), and its runs, 50 at a time, which the person can clear.
import { AgentFace, Button, Dialog, Switch } from "@zorel/ui"
import { t } from "@zorel/i18n"
import { useCallback, useEffect, useState } from "react"
import { useNavigate } from "react-router"
import { VirtualRows } from "../../components/virtual-rows"
import { engine } from "../../engine"
import { agentLook, agentName, type Around, type Run } from "./data"
import { RunRow } from "./run-row"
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
      (e: Error) => { if (live) { setRuns([]); setFailed(e.message) } }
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
    } catch (e) { setFailed((e as Error).message) } finally { setBusy(false) }
  }, [routineId, runs, busy])

  const clear = async () => {
    if (!routineId) return
    setConfirm(false); setBusy(true)
    try { await engine.routines.clearHistory(routineId); setRuns([]); setMore(false) } catch (e) { setFailed((e as Error).message) } finally { setBusy(false) }
  }

  if (!r) return <Dialog title="" isOpen={false} onClose={onClose}>{null}</Dialog>
  const now = Date.now()
  const agent = agentName(around.agents, r.agentId)
  const open = (run: Run) => { const to = runTarget(run, r); return to ? () => { onClose(); go(to) } : undefined }
  const pressed = runs?.find((x) => x.id === runId)
  return (
    <Dialog title={r.name} isOpen onClose={onClose} width={640}>
      <div className="rt-who">
        <AgentFace {...agentLook(around.agents, r.agentId)} size={32} />
        <span className="rt-item-text"><span className="rt-trunc rt-name">{agent}</span><span className="rt-trunc rt-muted rt-small">{whenOf(r, now, around.servers)}</span></span>
        <Switch isSelected={r.enabled} onChange={(on) => onToggle(r.id, on)} aria-label={t("routines.enabled", { name: r.name })}>{""}</Switch>
      </div>
      {pressed && (
        <section>
          <h3 className="rt-heading">{t("routines.thisRun")}</h3>
          <RunRow run={pressed} now={now} onOpen={open(pressed)} />
        </section>
      )}
      <div className="rt-actions">
        <Button variant="primary" size="sm" onPress={() => onRun(r.id)}>{t("routines.runNow")}</Button>
        <Button variant="secondary" size="sm" onPress={() => { onClose(); go(`/routines/${r.id}`) }}>{t("flows.edit")}</Button>
        <Button variant="secondary" size="sm" onPress={() => { onClose(); go(`/chat/${r.chatId}`) }}>{t("routines.openChat")}</Button>
        <Button variant="ghost" size="sm" onPress={() => { onClose(); go(`/agents/${r.agentId}`) }}>{t("routines.openAgent", { name: agent })}</Button>
      </div>
      {(error ?? failed) && <p role="alert" className="rt-danger">{error ?? failed}</p>}
      <section>
        <h3 className="rt-heading">{t("routines.history")}</h3>
        {runs === null ? <p className="rt-muted" role="status">{t("common.loading")}</p> : runs.length === 0 ? <p className="rt-muted">{t("routines.runs.empty")}</p> : (
          <VirtualRows own list separated className="rt-card rt-history" items={runs} getKey={(run) => run.id} estimate={RUN_ROW_PX} render={(run) => <RunRow run={run} now={now} onOpen={open(run)} />} />
        )}
      </section>
      {confirm ? (
        <div className="rt-stack">
          <p className="rt-muted">{t("routines.runs.clearBody")}</p>
          <div className="rt-row-end">
            <Button variant="ghost" size="sm" onPress={() => setConfirm(false)}>{t("common.cancel")}</Button>
            <Button variant="danger" size="sm" onPress={() => void clear()}>{t("routines.runs.clear")}</Button>
          </div>
        </div>
      ) : (
        <div className="rt-row-between">
          <Button variant="ghost" size="sm" isDisabled={!runs?.length || busy} onPress={() => setConfirm(true)}>{t("routines.runs.clear")}</Button>
          {more && !busy && <Button variant="secondary" size="sm" onPress={() => void loadMore()}>{t("routines.runs.more")}</Button>}
        </div>
      )}
      <div className="rt-row-end"><Button variant="secondary" onPress={onClose}>{t("common.close")}</Button></div>
    </Dialog>
  )
}
