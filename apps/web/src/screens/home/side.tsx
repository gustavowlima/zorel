// Home's right column: who works now, the day on a line, and the brief since the last one. No boxes.
import { formatTime, t } from "@zorel/i18n"
import { AgentFace, Button, Spinner, cx } from "@zorel/ui"
import { ChevronRight, Clock, ErrorIcon } from "@zorel/icons"
import { Fragment, useEffect, useState } from "react"
import { useNavigate } from "react-router"
import { Loading } from "../../components/loaded"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import { agentName, chatTitle, statusLabel } from "../../shell/labels"
import { paths } from "../../shell/navigation"
import { opensRunPage, runBroke, unreadDot } from "../../shell/rules"
import { usePaused } from "../../shell/sidebar-foot"
import { useShell } from "../../shell/store"
import type { Agent, Chat, Routine, Today } from "../../shell/types"
import { m } from "./messages"
import { Section, SIDE_ROW, TitleLink } from "./section"
import { foldRepeats, timelineOf, type Moment } from "./today"

/** "Téo and Luna are free", with the rest counted past two. */
function freeLine(names: readonly string[]): string {
  const [first, second] = names
  if (!first) return ""
  if (!second) return m("freeOne", { name: first })
  return names.length === 2 ? m("freeTwo", { first, second }) : m("freeMore", { first, second, count: names.length - 2 })
}

export function Working({ loading, chats, agents }: { loading: boolean; chats: readonly Chat[]; /** Who could be called here. */ agents: readonly Agent[] }) {
  const shell = useShell()
  const navigate = useNavigate()
  const { paused, toggle } = usePaused()
  if (loading) return <Section side title={t("home.workingNow")}><Loading compact /></Section>
  const lead = (c: Chat) => shell.statuses.get(c.id)?.agentId ?? c.agentIds[0]
  const busy = new Set([...shell.statuses.values()].filter((s) => s.state === "running").flatMap((s) => [s.agentId ?? shell.chats.find((c) => c.id === s.chatId)?.agentIds[0]]))
  const free = agents.filter((a) => !busy.has(a.id)).map((a) => a.name)
  if (chats.length === 0 && free.length === 0 && !paused) return null
  return (
    <Section side title={t("home.workingNow")} aside={<TitleLink onPress={toggle}>{paused ? t("pause.resume") : m("pauseAll")}</TitleLink>}>
      <div className="flex flex-col gap-1">
        {paused && <p className="m-0 text-small text-warning">{m("paused")}</p>}
        {chats.map((c) => {
          const index = shell.agents.findIndex((a) => a.id === lead(c))
          const agent = shell.agents[index]
          const status = shell.statuses.get(c.id)
          return (
            <button key={c.id} type="button" className={SIDE_ROW} onClick={() => navigate(paths.chat(c.id))}>
              {agent && <AgentFace name={agent.name} color={agent.color} position={index} size={28} />}
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-medium">{status ? statusLabel(status, shell.agents) : agentName(shell.agents, lead(c) ?? null)}</span>
                <span className="truncate text-small text-fg-muted">{chatTitle(c)}</span>
              </span>
              <Spinner label={t("tasks.state.working")} className="shrink-0 border-t-success!" />
            </button>
          )
        })}
        {free.length > 0 && <p className="m-0 mt-1 text-small text-fg-muted">{freeLine(free)}</p>}
      </div>
    </Section>
  )
}

const DAY = 86_400_000

/** The day's routines and calendar, or nothing while it can't be read: Home stays quiet about it. */
export function useTimeline(routines: readonly Routine[]): Moment[] {
  const from = new Date().setHours(0, 0, 0, 0)
  const week = useResource(() => engine.routines.week(from, from + DAY), ["routines"], `home.week:${from}`)
  const agenda = useResource(() => engine.agenda.list(from, from + DAY), ["agenda"], `home.day:${from}`)
  return timelineOf(
    week.state.kind === "ready" ? week.state.data : { runs: [], planned: [] },
    routines,
    agenda.state.kind === "ready" ? agenda.state.data.items : [],
    from,
    from + DAY
  )
}

const DOT: Record<Moment["state"], string> = {
  done: "bg-fg-dim",
  failed: "bg-danger",
  running: "bg-success",
  next: "inset-ring-[1.5px] inset-ring-fg-dim"
}

export function Day({ moments }: { moments: readonly Moment[] }) {
  const { agents } = useShell()
  const navigate = useNavigate()
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [])
  if (moments.length === 0) return null
  const passed = moments.filter((x) => x.at <= now).length
  const line = (
    <div className="-mt-1.5 mb-2 flex h-5 items-center gap-3" aria-current="time">
      <span className="w-10 flex-none text-small font-semibold tabular-nums">{formatTime(now)}</span>
      <span aria-hidden className="relative h-px flex-1 bg-accent-text before:absolute before:-top-0.75 before:left-0 before:size-1.75 before:rounded-full before:bg-accent-text" />
    </div>
  )
  return (
    <Section side title={m("today")} aside={<TitleLink onPress={() => navigate("/agenda")}>{t("nav.agenda")}</TitleLink>}>
      <div className="flex flex-col">
        {moments.map((x, i) => {
          const agent = x.agentId ? agentName(agents, x.agentId) : undefined
          const said = x.state === "running" ? m("running") : x.state === "done" && x.endedAt ? m("doneAt", { time: formatTime(x.endedAt) }) : undefined
          const failed = x.failures && x.failures > 1 ? m("failedTimes", { count: x.failures }) : x.state === "failed" ? t("routines.runs.failed") : undefined
          return (
            <Fragment key={x.key}>
              {i === passed && line}
              <button type="button" onClick={() => navigate(x.routineId ? `/routines/${x.routineId}` : "/agenda")} className="group grid min-h-14.5 w-full cursor-default grid-cols-[40px_7px_minmax(0,1fr)] items-start gap-x-3 border-0 bg-transparent p-0 text-left text-inherit [font:inherit]">
                <span className="text-small leading-body text-fg-muted tabular-nums">{formatTime(x.at)}</span>
                <span className="relative self-stretch">
                  <span aria-hidden className={cx("mt-2 block size-1.75 rounded-full", DOT[x.state])} />
                  {i < moments.length - 1 && <span aria-hidden className="absolute top-5 bottom-0 left-0.75 w-px bg-border" />}
                </span>
                <span className="flex min-w-0 flex-col rounded-control pb-2 transition-colors duration-(--dur-fast) group-hover:bg-hover group-active:bg-select">
                  <span className="line-clamp-2">{x.title}</span>
                  <span className="text-small text-fg-muted">
                    {[x.kind === "meeting" ? t("nav.agenda") : m("routine"), x.kind === "meeting" ? m("you") : agent, said].filter(Boolean).join(" · ")}
                    {failed && <> · <span className="text-danger">{failed}</span></>}
                  </span>
                </span>
              </button>
            </Fragment>
          )
        })}
        {passed === moments.length && line}
      </div>
    </Section>
  )
}

export function Brief({ shown, today, routines, nextRun, onRetry }: { shown: "loading" | "failed" | "rows"; today: Today | undefined; routines: readonly Routine[]; nextRun: Routine | undefined; onRetry: () => void }) {
  const navigate = useNavigate()
  if (shown === "failed") {
    return (
      <Section side title={t("home.today")}>
        <div role="alert" className="flex items-center gap-3 text-small text-fg">
          <ErrorIcon size={16} aria-hidden className="shrink-0 text-warning" />
          <span className="flex-1">{t("home.todayFailed")}</span>
          <Button size="sm" className="touch:h-11" onPress={onRetry}>{t("common.retry")}</Button>
        </div>
      </Section>
    )
  }
  if (shown === "loading" || !today) return <Section side title={t("home.today")}><Loading compact /></Section>
  const open = (runs: Today["needs"], latest: Today["needs"][number], routine: Routine) => {
    const unread = runs.filter(unreadDot).map((r) => r.id)
    if (unread.length > 0) engine.workspaces.markRunsRead(unread).then(onRetry, (e: unknown) => console.warn("today/read: the run didn't stay read", e))
    navigate(opensRunPage(latest) ? `/routines/${routine.id}/runs/${latest.id}` : paths.chat(routine.chatId))
  }
  const chevron = <ChevronRight size={16} aria-hidden className="shrink-0 text-fg-muted" />
  return (
    <Section side title={t("home.today")} aside={formatTime(today.from)}>
      <div className="flex flex-col gap-1">
        {foldRepeats([...today.needs, ...today.found]).map(({ run, runs }) => {
          const routine = routines.find((r) => r.id === run.routineId)
          const tones = runs.map(unreadDot)
          const dot = tones.includes("waiting") ? "waiting" : tones.includes("muted") ? "muted" : undefined
          const broke = runBroke(run.summary)
          const one = broke ? t(`routines.runs.${broke.how}`) : run.summary || t("routines.runs.outcome.something")
          const said = runs.length === 1 ? one : broke?.how === "failed" ? m("failedTimes", { count: runs.length }) : m("times", { said: one, count: runs.length })
          return (
            <button key={run.id} type="button" className={SIDE_ROW} onClick={routine ? () => open(runs, run, routine) : undefined} disabled={!routine}>
              {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: aria-label is set only together with role="img" (an unread dot); otherwise the dot is aria-hidden. */}
              <i className={cx("size-1.75 shrink-0 rounded-full", dot === "waiting" ? "bg-warning" : dot === "muted" ? "bg-accent-text" : "bg-fg-dim")} role={dot ? "img" : undefined} aria-label={dot ? t("notifications.unread") : undefined} aria-hidden={dot ? undefined : true} />
              <span className="flex min-w-0 flex-1 flex-col">
                {routine && <span className="truncate font-medium">{routine.name}</span>}
                <span className={cx("line-clamp-2 text-small", broke ? "text-danger" : "text-fg-muted")}>{said}</span>
              </span>
              {chevron}
            </button>
          )
        })}
        {today.quiet > 0 && (
          <button type="button" className={cx(SIDE_ROW, "text-small text-fg-muted")} onClick={() => navigate("/routines")}>
            <span className="min-w-0 flex-1">{t("today.quiet", { count: today.quiet })}</span>
            {chevron}
          </button>
        )}
        {nextRun && (
          <button type="button" className={cx(SIDE_ROW, "text-small text-fg-muted")} onClick={() => navigate("/routines")}>
            <Clock size={16} aria-hidden className="shrink-0" />
            <span className="min-w-0 flex-1">{t("home.nextRun", { name: nextRun.name, time: formatTime(nextRun.nextRunAt!) })}</span>
          </button>
        )}
      </div>
    </Section>
  )
}
