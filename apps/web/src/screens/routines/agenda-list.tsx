// Routines as a list in cards: what needs you first, then the active ones, then the paused. Each row: its agent, name,
// when it runs and next, what the last run said (the same failure repeated is one line), on/off and ⋯.
import { AgentFace, Page, Section, Switch, cx } from "@zorel/ui"
import { formatTime, t } from "@zorel/i18n"
import { useNavigate } from "react-router"
import { VirtualRows } from "../../components/virtual-rows"
import { engine } from "../../engine"
import { runBroke } from "../../shell/rules"
import { useResource } from "../../state/resource"
import { DAY_MS } from "../agenda/time"
import { agenda, statusOf, type Group } from "./agenda"
import { RoutineMenu } from "./actions"
import { agentLook, agentName, type Around, type Routine, type Week } from "./data"
import { scheduleWords } from "./flow/kinds"
import { tk } from "./i18n"
import { CARD, Lines, Problem } from "./parts"
import { lastOf, resultOf, whenOf } from "./routine-text"

/** A row's height before it is measured (the list mounts only the rows in view once it is long). */
const AGENDA_ROW_PX = 72

/** How far back the rows look for the last results. */
const RECENT_MS = 7 * DAY_MS

const BASE = "" // HACK: the engine's address lives in the Rust shell; the copied call address carries only its path until the shell exposes it.

interface RowActs {
  run: (id: string) => void
  toggle: (id: string, on: boolean) => void
  history: (id: string) => void
  askDelete: (r: Routine) => void
}

/** A cron that runs every N hours reads in words; other shapes keep the cron. */
function everyHours(cron: string): string | undefined {
  const n = /^0 \*\/(\d+) \* \* \*$/.exec(cron.trim())?.[1]
  return n ? t("routines.everyHours", { count: Number(n) }) : undefined
}

/** What the row says it does and when it runs next. */
function scheduleLine(r: Routine, at: number | null, now: number, around: Around): string {
  const words = r.onDayStart || r.watch ? whenOf({ ...r, enabled: true }, now, around.servers) : r.cron ? (scheduleWords(r.cron) ?? everyHours(r.cron) ?? r.cron) : r.token ? t("routines.agenda.events") : t("routines.onDemand")
  return [words, at === null ? undefined : t("routines.next", { when: formatTime(at, now) })].filter(Boolean).join(" · ")
}

export function AgendaList({ around, acts, error }: { around: Around; acts: RowActs; error: string | null }) {
  const go = useNavigate()
  const now = Date.now()
  const { state } = useResource(() => engine.routines.week(Date.now() - RECENT_MS, Date.now()), ["routines"], "routines.recent")
  const runs: Week["runs"] = state.kind === "ready" ? state.data.runs : []
  const results = new Map(around.routines.map((r) => [r.id, resultOf(runs.filter((run) => run.routineId === r.id))]))
  const failedLast = (r: Routine) => (results.get(r.id)?.times ?? 0) > 0 || r.lastStatus === "failed"
  const groups = agenda(around.routines, now, around.dayStart, (r) => failedLast(r) || around.waiting.has(r.chatId))
  return (
    <Page>
      {error && <Problem role="alert">{error}</Problem>}
      {groups.map(({ group, slots }) => (
        <Section key={group} title={groupTitle(group)}>
          <VirtualRows
            list
            className={cx(CARD, "@container m-0 list-none p-0")}
            rowClassName="flex min-h-18 items-center gap-4 border-t border-border px-5 py-2 transition-colors duration-(--dur-fast) hover:bg-hover motion-reduce:transition-none phone:gap-2.5 phone:px-4 first:border-t-0 data-[index='0']:border-t-0"
            items={slots}
            getKey={({ routine }) => routine.id}
            estimate={AGENDA_ROW_PX}
            render={({ routine: r, at }) => {
              const agent = agentName(around.agents, r.agentId)
              const result = results.get(r.id)
              const broke = result && runBroke(result.run.summary)
              const waiting = statusOf(r.enabled, around.waiting.has(r.chatId)) === "waiting"
              const said = waiting
                ? t("routines.status.waiting")
                : broke
                  ? [t(`routines.runs.${broke.how}`), broke.detail].filter(Boolean).join(": ")
                  : result
                    ? result.run.summary || tk(`routines.runs.outcome.${result.run.outcome}`)
                    : lastOf(r, now)
              const failed = !waiting && (broke !== undefined || (!result && r.lastStatus === "failed"))
              const age = result ? lastOf(r, now) : undefined
              const under = result && result.times > 1 ? [t("routines.repeated", { count: result.times }), age].filter(Boolean).join(" · ") : age
              const tone = waiting ? "text-warning" : failed ? "text-danger" : "text-fg-muted"
              return (
                <>
                  <AgentFace {...agentLook(around.agents, r.agentId)} size={36} />
                  <button type="button" className="flex min-w-0 flex-1 cursor-default self-stretch border-0 bg-transparent p-0 text-left [font:inherit] text-inherit" onClick={() => go(`/routines/${r.id}`)}>
                    <Lines className="justify-center">
                      <Lines.Title muted={!r.enabled} className="phone:line-clamp-2 phone:whitespace-normal">{r.name}</Lines.Title>
                      <Lines.Sub className="phone:line-clamp-2 phone:whitespace-normal">{`${agent} · ${scheduleLine(r, at, now, around)}`}</Lines.Sub>
                      {said && <Lines.Sub className={cx("hidden @max-[680px]:block", tone)}>{said}</Lines.Sub>}
                    </Lines>
                  </button>
                  <Lines className="w-72 flex-none text-small @max-[680px]:hidden" title={said}>
                    {said && <span className={cx("truncate", tone)}>{said}</span>}
                    {under && said !== under && <span className="truncate text-fg-muted">{under}</span>}
                  </Lines>
                  <Switch isSelected={r.enabled} onChange={(on) => acts.toggle(r.id, on)} aria-label={t("routines.enabled", { name: r.name })}>{""}</Switch>
                  <RoutineMenu routine={r} agent={agent} base={BASE} onRun={() => acts.run(r.id)} onHistory={() => acts.history(r.id)} onDelete={() => acts.askDelete(r)} />
                </>
              )
            }}
          />
        </Section>
      ))}
    </Page>
  )
}

function groupTitle(group: Group): string {
  return t(`routines.group.${group}`)
}
