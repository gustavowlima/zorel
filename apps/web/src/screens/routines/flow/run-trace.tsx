// One run, step by step (apps/desktop routines/flow/trace.rs): when it started, how long it took, what it cost and the
// flow version it ran on, then each step with its state, its output and (for a write that may have gone out when Zorel
// stopped) the person's choice. A run still going is read again every two seconds.
import { Button, ListGroup, Page, Skeleton, StatStrip, cx } from "@zorel/ui"
import { formatCost, formatDuration, formatStepDuration, formatTime, t } from "@zorel/i18n"
import { Check, Clock, Close, Minus, ShieldAlert, Warning, type ZIcon } from "@zorel/icons"
import { useCallback, useEffect, useRef, useState } from "react"
import { Link, useNavigate, useParams } from "react-router"
import { engine } from "../../../engine"
import { Crumbs } from "../../../shell/crumbs"
import { runBroke } from "../../../shell/rules"
import { TopBar } from "../../../shell/top-bar"
import { tk } from "../i18n"
import { detail, kindIcon, title } from "./kinds"
import { node as nodeOf, type Graph } from "./model"
import { CODE, Empty, RoutinePage, Stack, Surface } from "../parts"

const LIVE_MS = 2_000
const PREVIEW_LINES = 8

type Detail = Awaited<ReturnType<typeof engine.routines.runDetail>>
type Step = Detail["steps"][number]
/** How a step went, as its circle on the path (undefined: it runs now, a live dot) and the tone of its word. */
const MARK: Record<Step["state"], { icon?: ZIcon; circle: string; word: string }> = {
  running: { circle: "bg-success-soft text-success", word: "text-success" },
  done: { icon: Check, circle: "bg-success-soft text-success", word: "sr-only" },
  failed: { icon: Close, circle: "bg-danger-soft text-danger", word: "text-danger" },
  skipped: { icon: Minus, circle: "bg-control text-fg-muted", word: "text-fg-muted" },
  waiting: { icon: Clock, circle: "bg-wait-soft text-warning", word: "text-warning" },
  uncertain: { icon: Warning, circle: "bg-wait-soft text-warning", word: "text-warning" }
}

/** The circle of a step and the line down to the next one, green once the step is done. */
function StepMark({ state, last }: { state: Step["state"]; last: boolean }) {
  const { icon: Icon, circle } = MARK[state]
  return (
    <div aria-hidden data-state={state} className="flex flex-none flex-col items-center gap-1.5">
      <span className={cx("grid size-8 flex-none place-items-center rounded-full", circle)}>
        {Icon ? <Icon size={16} /> : <span className="size-2 rounded-full bg-success motion-safe:animate-[chat-pulse_1.6s_ease-in-out_infinite]" />}
      </span>
      {!last && <span className={cx("w-0.5 flex-1 rounded-full", state === "done" ? "bg-success/40" : "bg-border-strong")} />}
    </div>
  )
}

export function RunTrace() {
  const { id = "", runId = "" } = useParams()
  const go = useNavigate()
  const [detailState, setDetail] = useState<Detail | null>(null)
  const [failed, setFailed] = useState(false)
  const [graph, setGraph] = useState<Graph | null>(null)
  const [resolveFailed, setResolveFailed] = useState(false)
  const [full, setFull] = useState<Record<string, string>>({})
  const graphRef = useRef<Graph | null>(null)

  const load = useCallback(async () => {
    try {
      const d = await engine.routines.runDetail(id, runId)
      if (d.run.version != null && !graphRef.current) {
        const flow = await engine.routines.flowVersion(id, d.run.version).catch((e: Error) => { console.error("routines: reading the run's flow failed", e); return undefined })
        if (flow) { graphRef.current = structuredClone(flow.graph) as Graph; setGraph(graphRef.current) }
      }
      setDetail(d); setFailed(false)
      return d.run.state !== "done"
    } catch { setFailed(true); return false }
  }, [id, runId])

  useEffect(() => {
    graphRef.current = null; setGraph(null); setDetail(null)
    let live = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const tick = async () => { const again = await load(); if (live && again) timer = setTimeout(() => void tick(), LIVE_MS) }
    void tick()
    return () => { live = false; clearTimeout(timer) }
  }, [load])

  const bar = (
    <TopBar title={`${t("routines.title")} / ${t("flows.run.title")}`} back={{ label: t("flows.run.back"), onPress: () => go("/routines") }} crumbs={<Crumbs><Crumbs.Link onPress={() => go("/routines")}>{t("routines.title")}</Crumbs.Link><Crumbs.Current>{t("flows.run.title")}</Crumbs.Current></Crumbs>}>
      <Button variant="secondary" onPress={() => go(`/routines/${id}`)}>{t("flows.edit")}</Button>
    </TopBar>
  )
  if (failed && !detailState) return <RoutinePage>{bar}<Empty role="alert"><h2>{t("notFound.title")}</h2></Empty></RoutinePage>
  if (!detailState) return <RoutinePage>{bar}<Skeleton rows={4} label={t("common.loading")} /></RoutinePage>

  const { run, steps } = detailState
  const now = Date.now()
  const took = run.startedAt === null ? undefined : (run.endedAt ?? now) - run.startedAt
  const live = run.state !== "done" && run.version != null && steps.length > 0
  const resolve = async (stepId: string, choice: "again" | "skip" | "stop") => {
    try { await engine.routines.resolveStep(id, runId, stepId, choice); setResolveFailed(false) } catch { setResolveFailed(true) }
    void load()
  }
  const showAll = async (stepId: string) => {
    try { const r = await engine.routines.stepOutput(id, runId, stepId); setFull((f) => ({ ...f, [stepId]: r.text })) } catch (e) { console.error("routines: reading a step's whole output failed", e) }
  }
  const facts = [
    [t("flows.run.started"), run.startedAt === null ? t("routines.runs.queued") : formatTime(run.startedAt, now)],
    [t("flows.run.took"), took === undefined ? undefined : formatDuration(took)],
    [t("flows.run.cost"), run.cost && run.cost > 0 ? formatCost(run.cost) : undefined],
    [t("flows.run.version"), run.version != null ? `v${run.version}` : undefined]
  ] as const
  const broke = runBroke(run.summary)
  return (
    <>
      {bar}
      <Page list className="select-text">
        <StatStrip label={t("flows.run.title")} items={facts.flatMap(([label, value]) => (value === undefined ? [] : [{ label, value }]))} />
        {(run.summary || (run.outcome && !broke)) && <Surface as="section" className="flex flex-col gap-2 p-5 phone:p-4">
          {run.outcome && !broke && <div className={cx("font-medium", run.outcome === "needs" && "text-warning")}>{tk(`routines.runs.outcome.${run.outcome}`)}</div>}
          {run.summary && <p className={cx("m-0 wrap-anywhere", broke && "text-danger")}>{broke ? [t(`routines.runs.${broke.how}`), broke.detail].filter(Boolean).join(": ") : run.summary}</p>}
        </Surface>}
        <ListGroup title={t("flows.run.steps")} count={run.version == null ? undefined : steps.length}>
          {run.version == null ? <p className="m-0 px-5 py-4 text-fg-muted phone:px-0">{t("flows.run.noSteps")}</p> : steps.length === 0 ? <p className="m-0 px-5 py-4 text-fg-muted phone:px-0">{t("flows.run.notYet")}</p> : (
            <ol className="m-0 list-none px-5 py-5 phone:px-0 phone:py-1">
              {steps.map((s, i) => {
                const n = graph ? nodeOf(graph, s.nodeId) : undefined
                const name = n ? title(n) : s.nodeId
                const Kind = n && kindIcon(n.kind)
                const output = full[s.id] ?? s.output
                const lines = output.split("\n")
                const cut = full[s.id] === undefined && (lines.length > PREVIEW_LINES || s.full)
                const meta = [formatTime(s.startedAt, now), s.endedAt ? formatStepDuration(s.endedAt - s.startedAt) : undefined, s.attempt > 1 ? t("flows.run.tries", { count: s.attempt }) : undefined, s.branch === "yes" || s.branch === "no" ? tk(`flows.branch.${s.branch}`) : undefined].filter(Boolean).join(" · ")
                return (
                  <li key={s.id} className="flex gap-4 phone:gap-3">
                    <StepMark state={s.state} last={i === steps.length - 1} />
                    <Stack className={cx("min-w-0 flex-1 pt-1.5", i < steps.length - 1 && "pb-7")}>
                      <div className="flex flex-wrap items-center gap-x-3">
                        <span className="flex min-w-0 flex-1 items-center gap-2">
                          <strong className="truncate font-medium">{name}</strong>
                          {Kind && <Kind size={16} className="flex-none text-fg-dim" aria-hidden />}
                        </span>
                        <span className="text-small text-fg-muted tabular-nums">{meta}</span>
                        <span className={cx("text-small font-medium", MARK[s.state].word)}>{tk(`flows.state.${s.state}`)}</span>
                      </div>
                      {n && <span className="text-small text-fg-muted">{detail(n, [])}</span>}
                      {s.error && s.state !== "uncertain" && <p role="alert" className="m-0 rounded-item bg-danger-soft px-3 py-2 text-small text-danger wrap-anywhere">{s.error}</p>}
                      {s.state === "waiting" && <div><Link className="text-fg-muted underline underline-offset-2 hover:text-fg" to="/inbox">{t("flows.run.waiting")}</Link></div>}
                      {s.state === "uncertain" && (
                        // biome-ignore lint/a11y/useSemanticElements: a fieldset would add its own border and legend layout to this card; role=group names it
                        <Stack className="rounded-card bg-wait-soft p-3" role="group" aria-label={t("flows.uncertain.title")}>
                          <strong className="font-medium"><ShieldAlert size={16} aria-hidden /> {t("flows.uncertain.title")}</strong>
                          <p className="m-0">{resolveFailed ? t("flows.uncertain.failed") : t("flows.uncertain.body")}</p>
                          <div className="flex flex-wrap items-center gap-2">
                            <Button variant="primary" size="sm" onPress={() => void resolve(s.id, "again")}>{t("flows.uncertain.again")}</Button>
                            <Button variant="secondary" size="sm" onPress={() => void resolve(s.id, "skip")}>{t("flows.uncertain.skip")}</Button>
                            <Button size="sm" onPress={() => void resolve(s.id, "stop")}>{t("flows.uncertain.stop")}</Button>
                          </div>
                        </Stack>
                      )}
                      {output && <pre className={CODE}>{cut ? lines.slice(0, PREVIEW_LINES).join("\n") : output}</pre>}
                      {cut && <div><Button variant="ghost" size="sm" onPress={() => void showAll(s.id)}>{t("flows.run.showAll")}</Button></div>}
                    </Stack>
                  </li>
                )
              })}
            </ol>
          )}
        </ListGroup>
        {live && <p className="m-0 text-small text-fg-muted">{t("flows.run.resume", { n: Math.max(0, steps.length - 1) })}</p>}
      </Page>
    </>
  )
}
