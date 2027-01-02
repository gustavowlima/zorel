// A turn's trace (spec 035): the dialog with a round's totals and its turns on one time axis (trace-chart.tsx). The
// server builds the rows (GET /api/turns/:id/trace: rows, why and slowest come ready); this names and filters them. It reads itself
// again, at most once a second, while its chat's turns and steps move. When a team did the work (spec 066) it opens on the map of
// who asked whom (team-map/), with this same time view beside it: Map | Time at the foot.
import { formatCompact, formatCost, formatDuration, formatTime, t } from "@zorel/i18n"
import { Button, CenterSpinner, Dialog, DialogHeader, Segmented, Skeleton, StatStrip } from "@zorel/ui"
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { Failed } from "../../components/loaded"
import { engine } from "../../engine"
import { useShell } from "../../shell/store"
import { useChatCtx } from "./chat-context"
import { agentName, chatTitle, modelName } from "./model/labels"
import { matchesQuery } from "./model/rules"
import { readyOf } from "./model/team"
import { m } from "./team-map/messages"
import { Spent } from "./team-map/state"
import { TraceChart, type TraceGroup } from "./trace-chart"
import type { Trace, TraceRow } from "./types"

// The canvas is its own chunk: read only when a team's map is open.
const TeamMap = lazy(() => import("./team-map"))

const THROTTLE_MS = 1000
/** A teammate's own chat isn't followed here step by step: while a part is at work the trace is read again this often. */
const TEAM_MS = 3000

type Load = { kind: "loading" } | { kind: "ready"; trace: Trace; readAt: number } | { kind: "failed" }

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
        (trace) => alive.current && setLoad({ kind: "ready", trace, readAt: Date.now() }),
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

const NONE: ReadonlySet<string> = new Set()

export function TraceOverlay({ turnId, onClose }: { turnId: string; onClose: () => void }) {
  const ctx = useChatCtx()
  // The open trace follows the chat's turns and steps (a signature of them changes when one moves).
  const ping = useMemo(() => ctx.chat.lives.map((l) => `${l.turnId}:${l.steps.map((s) => s.status).join("")}`).join("|") + `:${ctx.chat.pending}`, [ctx.chat.lives, ctx.chat.pending])
  // And what the whole app hears of its team: who started or ended, and what was asked or answered.
  const { approvals, statuses } = useShell()
  const [tick, setTick] = useState(0)
  const [chats, setChats] = useState<ReadonlySet<string>>(NONE)
  const team = [...chats].map((id) => `${statuses.get(id)?.state ?? ""}${approvals.filter((a) => a.chatId === id).length}`).join()
  const { load, retry } = useTrace(turnId, `${ping}|${team}|${tick}`)
  const parts = load.kind === "ready" ? (load.trace.parts ?? []) : []
  const isTeam = parts.length > 1
  const live = parts.some((p) => p.state === "running" || (p.state === "queued" && p.turnIds.length > 0))
  useEffect(() => {
    if (parts.length) setChats(new Set(parts.map((p) => p.chatId)))
  }, [parts.map((p) => p.chatId).join()])
  useEffect(() => {
    if (!live) return
    const id = setInterval(() => setTick((n) => n + 1), TEAM_MS)
    return () => clearInterval(id)
  }, [live])
  const [view, setView] = useState<"map" | "time">("map")
  const [query, setQuery] = useState("")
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
    const stats = [
      { label: t("chat.trace.duration"), value: formatDuration(trace.durationMs) },
      { label: t("chat.trace.cost"), value: formatCost(trace.cost) },
      { label: tokensLabel, value: formatCompact(trace.inputTokens + trace.outputTokens) },
      { label: t("chat.trace.calls"), value: trace.modelCalls },
      { label: t("chat.trace.tools"), value: trace.toolCalls },
      { label: t("chat.trace.errors"), value: trace.errors > 0 ? <span className="text-danger">{trace.errors}</span> : 0 }
    ]
    const groups: TraceGroup[] = trace.turns.flatMap((turn) => {
      const steps = turn.rows.map((row) => ({ row, title: titleOf(row) })).filter((step) => matchesQuery(step.title, query))
      return steps.length === 0 && query.trim() !== "" ? [] : [{ turn, steps }]
    })
    body = (
      <>
        <p className="m-0 -mt-3 text-small leading-small text-fg-muted">{subtitle}</p>
        <StatStrip label={t("chat.trace.title")} items={stats} />
        <TraceChart trace={trace} groups={groups} query={query} onQuery={setQuery} />
        {groups.length === 0 && (
          <p className="m-0 flex items-center gap-2 text-small text-fg-muted">
            {t("chat.trace.nothing", { query: query.trim() })}
            <Button variant="ghost" size="sm" onPress={() => setQuery("")}>{t("chat.trace.clear")}</Button>
          </p>
        )}
      </>
    )
  }

  if (load.kind === "ready" && isTeam) {
    const { ready, total } = readyOf(parts)
    return (
      <Dialog
        title={parts[0]?.title || (ctx.record ? chatTitle(ctx.record) : t("chat.trace.title"))}
        isOpen
        onClose={onClose}
        width={1120}
        contentClassName="h-[min(46rem,var(--dialog-room))] gap-0 p-0"
        header={(title) => <div className="flex-none border-b border-border py-2.5 pr-3 pl-5 [&_.zr-dialog-title]:truncate [&_.zr-dialog-title]:text-body">
          <DialogHeader title={title} closeLabel={t("chat.trace.close")} onClose={onClose} />
        </div>}
      >
        {view === "map" ? (
          <Suspense fallback={<CenterSpinner label={t("common.loading")} />}>
            <TeamMap trace={load.trace} parts={parts} readAt={load.readAt} onClose={onClose} />
          </Suspense>
        ) : <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 pt-7 pb-5">{body}</div>}
        <footer className="flex h-13 flex-none items-center justify-between gap-3 border-t border-border px-3">
          <Segmented label={m("view")} options={[{ id: "map", label: m("map") }, { id: "time", label: m("time") }]} value={view} onChange={(id) => setView(id as typeof view)} />
          <span className="truncate pr-2 text-small leading-small text-fg-muted tabular-nums">{m("ready", { ready, total })} · <Spent ms={load.trace.durationMs} readAt={load.readAt} runs={live} /></span>
        </footer>
      </Dialog>
    )
  }
  return (
    <Dialog title={t("chat.trace.title")} isOpen onClose={onClose} width={1120} closeLabel={t("chat.trace.close")}>
      {body}
    </Dialog>
  )
}
