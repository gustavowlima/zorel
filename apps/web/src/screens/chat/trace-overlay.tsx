// A turn's trace (spec 035, prototype "Chat · Rastreamento"): the overlay that lays a round's turns on one time axis. The
// server builds the rows (GET /api/turns/:id/trace: rows, why and slowest come ready); this lays them out. It reads itself
// again, at most once a second, while its chat's turns and steps move.
import { formatCompact, formatCost, formatDuration, formatStepDuration, formatTime, t } from "@zorel/i18n"
import { AgentFace, Button, Dialog } from "@zorel/ui"
import { ArrowRight, ChevronDown, ChevronRight, Clock, FileText, MessageCircle, Minus, Repeat, Terminal, Wrench, X } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { engine } from "../../engine"
import { toneOf, useChatCtx } from "./chat-context"
import { agentName, modelName, switchText } from "./model/labels"
import { matchesQuery } from "./model/rules"
import type { Trace, TraceRow, TraceTurn } from "./types"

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
  }, [ping]) // eslint-disable-line react-hooks/exhaustive-deps

  return { load, retry: () => (setLoad({ kind: "loading" }), read()) }
}

const WHY: Record<string, (turn: TraceTurn, name: (id: string | null) => string) => string> = {
  you: () => t("chat.trace.whyYou"),
  fallback: () => t("chat.trace.whyLead"),
  router: (turn) => t("chat.trace.whyRouter", { note: (turn.why as { note: string }).note }),
  asked: (turn, name) => t("chat.trace.whyAsked", { name: name((turn.why as { agentId: string | null }).agentId) })
}

// `bar` is the bar's tone; without one the bar is live while its step runs.
const TILE: Record<string, { icon: ReactNode; tone: string; bar?: string }> = {
  model: { icon: <MessageCircle size={13} strokeWidth={1.6} />, tone: "secondary" },
  estimated: { icon: <MessageCircle size={13} strokeWidth={1.6} />, tone: "secondary", bar: "estimated" },
  failed: { icon: <X size={13} strokeWidth={1.6} />, tone: "danger", bar: "failed" },
  wait: { icon: <Clock size={13} strokeWidth={1.6} />, tone: "warning", bar: "wait" },
  switch: { icon: <Repeat size={13} strokeWidth={1.6} />, tone: "muted", bar: "quiet" },
  pass: { icon: <Minus size={13} strokeWidth={1.6} />, tone: "muted", bar: "quiet" }
}
const TOOL_ICON: Record<string, ReactNode> = {
  read: <FileText size={13} strokeWidth={1.6} />,
  edit: <FileText size={13} strokeWidth={1.6} />,
  run: <Terminal size={13} strokeWidth={1.6} />,
  delegate: <ArrowRight size={13} strokeWidth={1.6} />
}

function Bar({ trace, start, end, tone, label, tag }: { trace: Trace; start: number; end: number; tone: string; label: string; tag?: ReactNode }) {
  const span = Math.max(1, trace.to - trace.from)
  const left = Math.min(1, Math.max(0, (start - trace.from) / span))
  const width = Math.min(1 - left, Math.max(0, (end - start) / span))
  return (
    <div className="chat-trace-track">
      <span className="chat-trace-bar" data-tone={tone} style={{ marginLeft: `${left * 80}%`, width: `${width * 80}%` }} />
      <span className="chat-small chat-tone-muted">{label}</span>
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
  if (load.kind === "loading") body = <p className="chat-note" role="status">{t("common.loading")}</p>
  else if (load.kind === "failed")
    body = (
      <div className="chat-note" role="alert">
        <strong>{t("chat.trace.failed")}</strong>
        <p>{t("chat.trace.failedHint")}</p>
        <Button onPress={retry}>{t("common.retry")}</Button>
      </div>
    )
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
        <p className="chat-tone-muted chat-small">{subtitle}</p>
        <input className="zr-input chat-trace-search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("chat.trace.search")} aria-label={t("chat.trace.search")} />
        <dl className="chat-trace-stats">
          {stats.map(([label, value, bad]) => (
            <div key={label}>
              <dt className="chat-small chat-tone-muted">{label}</dt>
              <dd className={bad ? "chat-tone-danger" : undefined}>{value}</dd>
            </div>
          ))}
        </dl>
        <div className="chat-trace-main">
          <div className="chat-trace-list">
            <div className="chat-trace-axis chat-small chat-tone-dim">
              <span>{t("chat.trace.steps")}</span>
              <span className="chat-trace-ticks">{[0, 1, 2, 3].map((k) => <span key={k}>{formatDuration(((trace.to - trace.from) * k) / 3)}</span>)}</span>
            </div>
            {groups.length === 0 ? (
              <p className="chat-note">
                {t("chat.trace.nothing", { query: query.trim() })} <Button variant="ghost" size="sm" onPress={() => setQuery("")}>{t("chat.trace.clear")}</Button>
              </p>
            ) : null}
            {groups.map(({ turn, ti, titled }) => {
              const tone = toneOf(ctx.agents, turn.agentId)
              const start = turn.startedAt ?? trace.from
              const end = turn.endedAt ?? trace.at
              const cost = turn.calls.reduce((sum, c) => sum + (c.cost ?? 0), 0)
              const model = turn.calls.at(-1)?.model
              const live = turn.state === "running" || turn.state === "queued"
              const isFolded = folded.has(ti) && !searching
              const why = WHY[turn.why.kind]!(turn, name)
              return (
                <div key={turn.id} className="chat-trace-group">
                  <button type="button" className="chat-trace-agent" aria-expanded={!isFolded} onClick={() => setFolded((f) => { const n = new Set(f); if (!n.delete(ti)) n.add(ti); return n })}>
                    <span className="chat-trace-label">
                      {isFolded ? <ChevronRight size={13} strokeWidth={1.6} aria-hidden /> : <ChevronDown size={13} strokeWidth={1.6} aria-hidden />}
                      <AgentFace color={tone.color} position={tone.position} size={20} />
                      <span>
                        <strong>{name(turn.agentId)}</strong>
                        <span className="chat-small chat-tone-muted">{model ? `${why} · ${modelName(model, ctx.models)}` : why}</span>
                      </span>
                    </span>
                    <Bar trace={trace} start={start} end={end} tone={live ? "live" : "turn"} label={cost > 0 ? `${formatDuration(end - start)} · ${formatCost(cost)}` : formatDuration(end - start)} />
                  </button>
                  {isFolded
                    ? null
                    : titled.map(({ row, ri, title }) => {
                        const step = row.stepId ? turn.steps.find((s) => s.id === row.stepId) : undefined
                        const tile: { icon: ReactNode; tone: string; bar?: string } =
                          row.kind === "tool" ? { icon: TOOL_ICON[step?.kind ?? ""] ?? <Wrench size={13} strokeWidth={1.6} />, tone: "secondary" } : TILE[row.kind]!
                        const running = step?.status === "running"
                        const barTone = tile.bar ?? (running ? "live" : "step")
                        const isSelected = selected?.[0] === ti && selected[1] === ri
                        return (
                          <button key={ri} type="button" className="chat-trace-row" aria-pressed={isSelected} onClick={() => setSelected(isSelected ? undefined : [ti, ri])}>
                            <span className="chat-trace-label">
                              <span className={`chat-trace-tile chat-tone-${tile.tone}`}>{tile.icon}</span>
                              <span className="chat-trace-title">{title}</span>
                            </span>
                            <Bar
                              trace={trace}
                              start={row.startedAt}
                              end={row.endedAt}
                              tone={barTone}
                              label={row.kind === "switch" ? "" : formatStepDuration(Math.max(0, row.endedAt - row.startedAt))}
                              tag={row.slowest ? <span className="chat-pill-warning">{t("chat.trace.slowest")}</span> : undefined}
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
        <Button variant="ghost" onPress={onClose}>{t("chat.trace.close")}</Button>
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
    <aside className="chat-trace-detail" aria-label={title}>
      <p className="chat-small chat-tone-muted">{eyebrow}</p>
      <strong>{title}</strong>
      <dl>
        {facts.map(([k, v]) => (
          <div key={k}>
            <dt className="chat-tone-muted">{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      {code.map((c, i) => <pre key={i} className="chat-codebox">{c}</pre>)}
      <section><h4 className="chat-small chat-tone-muted">{t("chat.trace.why")}</h4><p>{why}</p></section>
      {switches.length > 0 ? <section><h4 className="chat-small chat-tone-muted">{t("chat.trace.switch")}</h4><p>{switches.join("\n")}</p></section> : null}
    </aside>
  )
}
