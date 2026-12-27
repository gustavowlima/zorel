// A turn's trace (spec 035, prototype "Chat · Rastreamento"): the overlay that lays a round's turns on one time axis. The
// server builds the rows (GET /api/turns/:id/trace: rows, why and slowest come ready); this lays them out. It reads itself
// again, at most once a second, while its chat's turns and steps move.
import { formatCompact, formatCost, formatDuration, formatStepDuration, formatTime, t } from "@zorel/i18n"
import { AgentFace, Button, Dialog, SearchField, Skeleton, cx } from "@zorel/ui"
import { ArrowRight, ChevronDown, ChevronRight, Clock, DocumentIcon, CommentIcon, Minus, Repeat, Terminal, Wrench, Close } from "@zorel/icons"
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { Failed } from "../../components/loaded"
import { engine } from "../../engine"
import { toneOf, useChatCtx } from "./chat-context"
import { agentName, modelName, switchText } from "./model/labels"
import { matchesQuery } from "./model/rules"
import type { Trace, TraceRow, TraceTurn } from "./types"
import { TONE, type Tone } from "./ui"

const SMALL = "text-small leading-small"
const MUTED_SMALL = cx(SMALL, TONE.muted)
const LABEL_W = "w-80 flex-none phone:w-1/2"
const LABEL = `flex min-w-0 items-center gap-2 pr-3 ${LABEL_W}`
// What a bar leaves free at its right for its words ("16s · US$ 0,11", the slowest tag); the time scale stops there too.
const WORDS = "9.5rem"
const ROW_BASE = "flex w-full items-center bg-transparent p-0 text-left text-fg [font:inherit]"
// A bar's colour by tone; the dashed and the waiting bars are outlined.
const BAR: Record<string, string> = {
  step: "bg-fg-muted",
  turn: "bg-bg-control-hover",
  live: "bg-accent",
  failed: "bg-danger",
  quiet: "bg-fg-dim",
  estimated: "border border-dashed border-fg-dim bg-transparent",
  wait: "border border-warning bg-wait-soft"
}

const THROTTLE_MS = 1000

type Load = { kind: "loading" } | { kind: "ready"; trace: Trace } | { kind: "failed" }

/** The trace of `turnId`, read now and again (throttled) each time `ping` changes. A refresh that fails keeps what was shown. */
function useTrace(turnId: string, ping: string): { load: Load; retry: () => void } {
  const [load, setLoad] = useState<Load>({ kind: "loading" })
  const fetching = useRef(false)
  const stale = useRef(false)
  const alive = useRef(true)

  const read = useCallback(() => {
    fetching.current = true
    engine.chats
      .trace(turnId)
      .then(
        (trace) => alive.current && setLoad({ kind: "ready", trace }),
        (error: unknown) => {
          console.error("trace", error)
          if (alive.current) setLoad((now) => (now.kind === "ready" ? now : { kind: "failed" }))
        }
      )
      .finally(() => {
        fetching.current = false
        if (alive.current && stale.current) {
          stale.current = false
          setTimeout(() => alive.current && read(), THROTTLE_MS)
        }
      })
  }, [turnId])

  useEffect(() => {
    alive.current = true
    setLoad({ kind: "loading" })
    read()
    return () => {
      alive.current = false
    }
  }, [read])
  useEffect(() => {
    if (fetching.current) stale.current = true
    else if (alive.current && ping !== "") read()
    // `read` is stable per turn; only a change of `ping` asks for another read.
  }, [ping])

  return { load, retry: () => (setLoad({ kind: "loading" }), read()) }
}

const WHY: Record<string, (turn: TraceTurn, name: (id: string | null) => string) => string> = {
  you: () => t("chat.trace.whyYou"),
  fallback: () => t("chat.trace.whyLead"),
  router: (turn) => t("chat.trace.whyRouter", { note: (turn.why as { note: string }).note }),
  asked: (turn, name) => t("chat.trace.whyAsked", { name: name((turn.why as { agentId: string | null }).agentId) })
}

// `bar` is the bar's tone; without one the bar is live while its step runs.
const TILE: Record<string, { icon: ReactNode; tone: Tone; bar?: string }> = {
  model: { icon: <CommentIcon size={16} />, tone: "secondary" },
  estimated: { icon: <CommentIcon size={16} />, tone: "secondary", bar: "estimated" },
  failed: { icon: <Close size={16} />, tone: "danger", bar: "failed" },
  wait: { icon: <Clock size={16} />, tone: "warning", bar: "wait" },
  switch: { icon: <Repeat size={16} />, tone: "muted", bar: "quiet" },
  pass: { icon: <Minus size={16} />, tone: "muted", bar: "quiet" }
}
const TOOL_ICON: Record<string, ReactNode> = {
  read: <DocumentIcon size={16} />,
  edit: <DocumentIcon size={16} />,
  run: <Terminal size={16} />,
  delegate: <ArrowRight size={16} />
}

function Bar({ trace, start, end, tone, label, tag }: { trace: Trace; start: number; end: number; tone: string; label: string; tag?: ReactNode }) {
  const span = Math.max(1, trace.to - trace.from)
  const left = Math.min(1, Math.max(0, (start - trace.from) / span))
  const width = Math.min(1 - left, Math.max(0, (end - start) / span))
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2">
      <span className={cx("block h-2.5 min-w-1 flex-none rounded-full", BAR[tone])} data-tone={tone} style={{ marginLeft: `calc((100% - ${WORDS}) * ${left})`, width: `calc((100% - ${WORDS}) * ${width})` }} />
      <span className={cx("whitespace-nowrap", MUTED_SMALL)}>{label}</span>
      {tag}
    </div>
  )
}

export function TraceOverlay({ turnId, onClose }: { turnId: string; onClose: () => void }) {
  const ctx = useChatCtx()
  // The open trace follows the chat's turns and steps (a signature of them changes when one moves).
  const ping = useMemo(() => ctx.chat.lives.map((l) => `${l.turnId}:${l.steps.map((s) => s.status).join("")}`).join("|") + `:${ctx.chat.pending}`, [ctx.chat.lives, ctx.chat.pending])
  const { load, retry } = useTrace(turnId, ping)
  const [query, setQuery] = useState("")
  const [selected, setSelected] = useState<[number, number]>()
  const [folded, setFolded] = useState<ReadonlySet<number>>(new Set())
  const name = (id: string | null) => agentName(ctx.agents, id)

  const titleOf = (row: TraceRow): string => {
    if (row.kind === "model") return t("chat.trace.model", { model: row.call ? modelName(row.call.data.model, ctx.models) : "" })
    if (row.kind === "estimated") return t("chat.trace.estimated")
    if (row.kind === "switch") return t("chat.trace.switched", { model: row.switch ? modelName(row.switch.toModel, ctx.models) : "" })
    if (row.kind === "wait") return t("chat.trace.waiting", { title: row.title })
    return row.title
  }

  let body: ReactNode
  if (load.kind === "loading") body = <Skeleton rows={5} row="line" label={t("common.loading")} />
  else if (load.kind === "failed")
    body = <Failed text={t("chat.trace.failed")} detail={t("chat.trace.failedHint")} onRetry={retry} />
  else {
    const trace = load.trace
    const first = trace.turns.find((x) => x.id === trace.turnId) ?? trace.turns[0]
    const agents = new Set(trace.turns.map((x) => x.agentId))
    const subtitle = first
      ? (() => {
          const s = t("chat.trace.subtitle", { agent: name(first.agentId), time: formatTime(first.startedAt ?? 0) })
          return trace.turns.length > 1 ? t("chat.trace.round", { subtitle: s, count: agents.size }) : s
        })()
      : ""
    const tokensLabel = trace.cachedTokens > 0 && trace.inputTokens > 0 ? t("chat.trace.tokensCache", { share: Math.min(100, Math.round((trace.cachedTokens / trace.inputTokens) * 100)) }) : t("chat.trace.tokens")
    const stats: [string, string, boolean][] = [
      [t("chat.trace.duration"), formatDuration(trace.durationMs), false],
      [t("chat.trace.cost"), formatCost(trace.cost), false],
      [tokensLabel, formatCompact(trace.inputTokens + trace.outputTokens), false],
      [t("chat.trace.calls"), String(trace.modelCalls), false],
      [t("chat.trace.tools"), String(trace.toolCalls), false],
      [t("chat.trace.errors"), String(trace.errors), trace.errors > 0]
    ]
    const searching = query.trim() !== ""
    const groups = trace.turns.flatMap((turn, ti) => {
      const titled = turn.rows.map((row, ri) => ({ row, ri, title: titleOf(row) })).filter((x) => matchesQuery(x.title, query))
      return titled.length === 0 && searching ? [] : [{ turn, ti, titled }]
    })
    const picked = selected ? trace.turns[selected[0]]?.rows[selected[1]] : undefined
    const pickedTurn = selected ? trace.turns[selected[0]] : undefined
    body = (
      <>
        <p className={cx("m-0 -mt-3", MUTED_SMALL)}>{subtitle}</p>
        <SearchField fill value={query} onChange={setQuery} label={t("chat.trace.search")} />
        <dl className="m-0 grid grid-cols-6 border-b phone:grid-cols-3 border-border p-0">
          {stats.map(([label, value, bad]) => (
            <div key={label} className="flex min-w-0 flex-col gap-1 py-3 pr-4">
              <dt className={cx(MUTED_SMALL, "truncate text-small-sm")}>{label}</dt>
              <dd className={cx("m-0 truncate text-title font-semibold tabular-nums", bad && TONE.danger)}>{value}</dd>
            </div>
          ))}
        </dl>
        <div className="flex max-h-[50vh] min-h-0 phone:max-h-none phone:flex-col">
          <div className="min-w-0 flex-1 overflow-y-auto">
            <div className={cx("flex h-(--control-h-sm) items-center border-b border-border", SMALL, TONE.dim)}>
              <span className={LABEL_W}>{t("chat.trace.steps")}</span>
              <span className="min-w-0 flex-1 phone:hidden" style={{ paddingRight: WORDS }}>
                <span className="flex justify-between">{[0, 1, 2, 3].map((k) => <span key={k}>{formatDuration(((trace.to - trace.from) * k) / 3)}</span>)}</span>
              </span>
            </div>
            {groups.length === 0 ? (
              <p className="m-0 px-6 py-3 text-fg-muted">
                {t("chat.trace.nothing", { query: query.trim() })} <Button variant="ghost" size="sm" onPress={() => setQuery("")}>{t("chat.trace.clear")}</Button>
              </p>
            ) : null}
            {groups.map(({ turn, ti, titled }, place) => {
              const tone = toneOf(ctx.agents, turn.agentId)
              const start = turn.startedAt ?? trace.from
              const end = turn.endedAt ?? trace.at
              const cost = turn.calls.reduce((sum, c) => sum + (c.cost ?? 0), 0)
              const model = turn.calls.at(-1)?.model
              const live = turn.state === "running" || turn.state === "queued"
              const isFolded = folded.has(ti) && !searching
              const why = WHY[turn.why.kind]!(turn, name)
              const about = model ? `${modelName(model, ctx.models)} · ${why}` : why
              return (
                <div key={turn.id}>
                  <button type="button" className={cx(ROW_BASE, "h-13 rounded-none", place > 0 && "border-t border-border")} aria-expanded={!isFolded} onClick={() => setFolded((f) => { const n = new Set(f); if (!n.delete(ti)) n.add(ti); return n })}>
                    <span className={cx(LABEL, "pl-3")}>
                      {isFolded ? <ChevronRight size={16} aria-hidden /> : <ChevronDown size={16} aria-hidden />}
                      <AgentFace name={tone.name} color={tone.color} position={tone.position} size={20} />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <strong className="truncate font-medium">{name(turn.agentId)}</strong>
                        <span className={cx(MUTED_SMALL, "truncate")} title={about}>{about}</span>
                      </span>
                    </span>
                    <Bar trace={trace} start={start} end={end} tone={live ? "live" : "turn"} label={cost > 0 ? `${formatDuration(end - start)} · ${formatCost(cost)}` : formatDuration(end - start)} />
                  </button>
                  {isFolded
                    ? null
                    : titled.map(({ row, ri, title }) => {
                        const step = row.stepId ? turn.steps.find((s) => s.id === row.stepId) : undefined
                        const tile: { icon: ReactNode; tone: Tone; bar?: string } =
                          row.kind === "tool" ? { icon: TOOL_ICON[step?.kind ?? ""] ?? <Wrench size={16} />, tone: "secondary" } : TILE[row.kind]!
                        const running = step?.status === "running"
                        const barTone = tile.bar ?? (running ? "live" : "step")
                        const isSelected = selected?.[0] === ti && selected[1] === ri
                        return (
                          <button key={ri} type="button" className={cx(ROW_BASE, "h-10 rounded-item transition-colors duration-(--dur-fast) ease-out hover:bg-hover aria-pressed:bg-control")} aria-pressed={isSelected} onClick={() => setSelected(isSelected ? undefined : [ti, ri])}>
                            <span className={cx(LABEL, "gap-2.5 pr-4 pl-10")}>
                              <span className={cx("inline-flex size-5.5 flex-none items-center justify-center rounded-tag bg-hover", TONE[tile.tone])}>{tile.icon}</span>
                              <span className="truncate text-body-xs text-fg-secondary" title={title}>{title}</span>
                            </span>
                            <Bar
                              trace={trace}
                              start={row.startedAt}
                              end={row.endedAt}
                              tone={barTone}
                              label={row.kind === "switch" ? "" : formatStepDuration(Math.max(0, row.endedAt - row.startedAt))}
                              tag={row.slowest ? <span className="rounded-full bg-wait-soft px-2 whitespace-nowrap text-label text-warning">{t("chat.trace.slowest")}</span> : undefined}
                            />
                          </button>
                        )
                      })}
                </div>
              )
            })}
          </div>
          {picked && pickedTurn ? <Detail row={picked} turn={pickedTurn} title={titleOf(picked)} /> : null}
        </div>
      </>
    )
  }

  return (
    <Dialog title={t("chat.trace.title")} isOpen onClose={onClose} width={1120}>
      {body}
      <div className="zr-dialog-actions">
        <Button onPress={onClose}>{t("chat.trace.close")}</Button>
      </div>
    </Dialog>
  )
}

/** The selected row's detail: how long, first token, tokens, cost, why this agent, the model switch, the output. */
function Detail({ row, turn, title }: { row: TraceRow; turn: TraceTurn; title: string }) {
  const ctx = useChatCtx()
  const name = agentName(ctx.agents, turn.agentId)
  const facts: [string, string][] = [[t("chat.trace.duration"), formatStepDuration(Math.max(0, row.endedAt - row.startedAt))]]
  let eyebrow = name
  if (row.call) {
    const c = row.call.data
    eyebrow = `${name} · ${t("chat.trace.callOf", { n: row.call.seq, of: row.call.of })}`
    if (c.firstTokenAt !== null) facts.push([t("chat.trace.firstToken"), formatStepDuration(c.firstTokenAt - c.startedAt)])
    facts.push([t("chat.trace.input"), formatCompact(c.inputTokens)])
    if (c.cachedTokens > 0) facts.push([t("chat.trace.cached"), formatCompact(c.cachedTokens)])
    facts.push([t("chat.trace.output"), formatCompact(c.outputTokens)])
    if (c.cost !== null) facts.push([t("chat.trace.cost"), formatCost(c.cost)])
  }
  const step = row.stepId ? turn.steps.find((s) => s.id === row.stepId) : undefined
  const code = step ? [step.detail, step.output].filter((x) => x.trim() !== "") : []
  const switches = turn.switches.map((sw) => switchText(sw, ctx.accounts, ctx.models))
  const why = WHY[turn.why.kind]!(turn, (id) => agentName(ctx.agents, id))
  return (
    <aside className="flex w-80 flex-none flex-col gap-2.5 overflow-y-auto border-l border-border px-5 phone:w-auto phone:border-t phone:border-l-0 phone:px-0 phone:pt-4" aria-label={title}>
      <p className={cx("m-0", MUTED_SMALL)}>{eyebrow}</p>
      <strong className="font-medium">{title}</strong>
      <dl className="m-0">
        {facts.map(([k, v]) => (
          <div key={k} className="flex justify-between">
            <dt className={TONE.muted}>{k}</dt>
            <dd className="m-0">{v}</dd>
          </div>
        ))}
      </dl>
      {/* biome-ignore lint/suspicious/noArrayIndexKey: code blocks are an ordered list of strings that can repeat. */}
      {code.map((c, i) => <pre key={i} className="m-0 rounded-block bg-code px-2.5 py-1.5 font-[ui-monospace,SF_Mono,Menlo,Consolas,monospace] text-small leading-small wrap-anywhere whitespace-pre-wrap text-fg-secondary">{c}</pre>)}
      <section className="flex flex-col gap-1 border-t border-border pt-2.5 whitespace-pre-line"><h4 className={cx("m-0", MUTED_SMALL)}>{t("chat.trace.why")}</h4><p className="m-0">{why}</p></section>
      {switches.length > 0 ? <section className="flex flex-col gap-1 border-t border-border pt-2.5 whitespace-pre-line"><h4 className={cx("m-0", MUTED_SMALL)}>{t("chat.trace.switch")}</h4><p className="m-0">{switches.join("\n")}</p></section> : null}
    </aside>
  )
}
