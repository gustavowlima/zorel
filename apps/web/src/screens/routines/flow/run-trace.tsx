// One run, step by step (apps/desktop routines/flow/trace.rs): when it started, how long it took, what it cost and the
// flow version it ran on, then each step with its state, its output and (for a write that may have gone out when Zorel
// stopped) the person's choice. A run still going is read again every two seconds.
import { Button, Pill, Skeleton } from "@zorel/ui"
import { formatCost, formatDuration, formatStepDuration, formatTime, t } from "@zorel/i18n"
import { ShieldAlert } from "@zorel/icons"
import { useCallback, useEffect, useRef, useState } from "react"
import { Link, useNavigate, useParams } from "react-router"
import { engine } from "../../../engine"
import { Crumbs } from "../../../shell/crumbs"
import { TopBar } from "../../../shell/top-bar"
import { tk } from "../i18n"
import { detail, KindTile, title } from "./kinds"
import { node as nodeOf, type Graph } from "./model"

const LIVE_MS = 2_000
const PREVIEW_LINES = 8

type Detail = Awaited<ReturnType<typeof engine.routines.runDetail>>
type Step = Detail["steps"][number]
const TONE: Record<Step["state"], "accent" | "success" | "danger" | "neutral" | "warning"> = { running: "accent", done: "success", failed: "danger", skipped: "neutral", waiting: "warning", uncertain: "warning" }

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
  if (failed && !detailState) return <section className="rt-page">{bar}<div role="alert" className="rt-empty"><h2>{t("notFound.title")}</h2></div></section>
  if (!detailState) return <section className="rt-page">{bar}<Skeleton rows={4} label={t("common.loading")} /></section>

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
  return (
    <section className="rt-page rt-trace">
      {bar}
      {run.outcome && <div><Pill tone={run.outcome === "needs" ? "warning" : run.outcome === "something" ? "accent" : "neutral"}>{tk(`routines.runs.outcome.${run.outcome}`)}</Pill></div>}
      <dl className="rt-card rt-facts">
        <div><dt>{t("flows.run.started")}</dt><dd>{run.startedAt === null ? t("routines.runs.queued") : formatTime(run.startedAt, now)}</dd></div>
        <div><dt>{t("flows.run.took")}</dt><dd>{took === undefined ? "—" : formatDuration(took)}</dd></div>
        <div><dt>{t("flows.run.cost")}</dt><dd>{run.cost && run.cost > 0 ? formatCost(run.cost) : "—"}</dd></div>
        <div><dt>{t("flows.run.version")}</dt><dd>{run.version != null ? `v${run.version}` : "—"}</dd></div>
      </dl>
      {run.summary && <p>{run.summary}</p>}
      <h2 className="rt-heading">{t("flows.run.steps")}</h2>
      {run.version == null ? <p className="rt-muted">{t("flows.run.noSteps")}</p> : steps.length === 0 ? <p className="rt-muted">{t("flows.run.notYet")}</p> : (
        <ol className="rt-card rt-plain rt-trace-steps">
          {steps.map((s, i) => {
            const n = graph ? nodeOf(graph, s.nodeId) : undefined
            const name = n ? title(n) : s.nodeId
            const output = full[s.id] ?? s.output
            const lines = output.split("\n")
            const cut = full[s.id] === undefined && (lines.length > PREVIEW_LINES || s.full)
            const meta = [formatTime(s.startedAt, now), s.endedAt ? formatStepDuration(s.endedAt - s.startedAt) : undefined, s.attempt > 1 ? t("flows.run.tries", { count: s.attempt }) : undefined, s.branch === "yes" || s.branch === "no" ? tk(`flows.branch.${s.branch}`) : undefined].filter(Boolean).join(" · ")
            return (
              <li key={s.id} className="rt-trace-step">
                {n ? <KindTile kind={n.kind} size={28} /> : <span style={{ width: 28 }} />}
                <div className="rt-stack">
                  <div className="rt-row-between">
                    <strong className="rt-trunc">{i > 0 ? `${i} · ${name}` : name}</strong>
                    <span className="rt-trunc rt-dim rt-small">{meta}</span>
                    <Pill tone={TONE[s.state]}>{tk(`flows.state.${s.state}`)}</Pill>
                  </div>
                  {n && <span className="rt-muted">{detail(n, [])}</span>}
                  {s.error && s.state !== "uncertain" && <p className="rt-danger">{s.error}</p>}
                  {s.state === "waiting" && <div><Link className="rt-link" to="/inbox">{t("flows.run.waiting")}</Link></div>}
                  {s.state === "uncertain" && (
                    // biome-ignore lint/a11y/useSemanticElements: a fieldset would add its own border and legend layout to this card; role=group names it
                    <div className="rt-card rt-stack rt-uncertain" role="group" aria-label={t("flows.uncertain.title")}>
                      <strong className="font-medium"><ShieldAlert size={16} aria-hidden /> {t("flows.uncertain.title")}</strong>
                      <p>{resolveFailed ? t("flows.uncertain.failed") : t("flows.uncertain.body")}</p>
                      <div className="rt-chips">
                        <Button variant="primary" size="sm" onPress={() => void resolve(s.id, "again")}>{t("flows.uncertain.again")}</Button>
                        <Button variant="secondary" size="sm" onPress={() => void resolve(s.id, "skip")}>{t("flows.uncertain.skip")}</Button>
                        <Button variant="ghost" size="sm" onPress={() => void resolve(s.id, "stop")}>{t("flows.uncertain.stop")}</Button>
                      </div>
                    </div>
                  )}
                  {output && <pre className="rt-code">{cut ? lines.slice(0, PREVIEW_LINES).join("\n") : output}</pre>}
                  {cut && <div><Button variant="ghost" size="sm" onPress={() => void showAll(s.id)}>{t("flows.run.showAll")}</Button></div>}
                </div>
              </li>
            )
          })}
        </ol>
      )}
      {live && <p className="rt-dim">{t("flows.run.resume", { n: Math.max(0, steps.length - 1) })}</p>}
    </section>
  )
}
