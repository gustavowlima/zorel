// Routines as an agenda: timed ones by day, then what runs when something happens, on demand, and what is off. Each row:
// its time, its agent, name and hint, Run now, ⋯ and on/off.
import { AgentFace, Button, Page, Pill, Switch, cx } from "@zorel/ui"
import { t } from "@zorel/i18n"
import { ErrorIcon } from "@zorel/icons"
import { useNavigate } from "react-router"
import { VirtualRows } from "../../components/virtual-rows"
import { agenda, statusOf, type Group } from "./agenda"
import { RoutineMenu } from "./actions"
import { agentLook, agentName, type Around, type Routine } from "./data"
import { hm, weekdayDate } from "../agenda/format"
import { DAY_MS, dayOf, minutesOf } from "../agenda/time"
import { CARD, Heading, Lines, Problem } from "./parts"
import { lastOf, whenOf } from "./routine-text"

/** A row's height before it is measured (the list mounts only the rows in view once it is long). */
const AGENDA_ROW_PX = 64

const BASE = "" // HACK: the engine's address lives in the Rust shell; the copied call address carries only its path until the shell exposes it.

function groupTitle(g: Group, now: number): string {
  switch (g.kind) {
    case "day":
      return dayOf(g.at) === dayOf(now) ? t("routines.agenda.today") : dayOf(g.at) === dayOf(now + DAY_MS) ? t("routines.agenda.tomorrow") : weekdayDate(g.at)
    case "events": return t("routines.agenda.events")
    case "onDemand": return t("routines.agenda.onDemand")
    case "off": return t("routines.agenda.off")
  }
}

interface RowActs {
  run: (id: string) => void
  toggle: (id: string, on: boolean) => void
  history: (id: string) => void
  askDelete: (r: Routine) => void
}

export function AgendaList({ around, acts, error }: { around: Around; acts: RowActs; error: string | null }) {
  const go = useNavigate()
  const now = Date.now()
  const groups = agenda(around.routines, now, around.dayStart)
  const lane = groups.some((g) => g.group.kind === "day")
  return (
    <Page className="gap-3 phone:p-0">
      <p className="m-0 text-fg-muted">{t("routines.intro")}</p>
      {groups.map(({ group, slots }) => (
        <section key={`${group.kind}${group.kind === "day" ? group.at : ""}`} aria-label={groupTitle(group, now)}>
          <Heading>{groupTitle(group, now)} <Pill>{slots.length}</Pill></Heading>
          <VirtualRows
            list
            className={cx(CARD, "m-0 list-none p-0")}
            rowClassName="flex min-h-15.5 items-center gap-3 border-t border-border pr-3.5 pl-4.5 phone:gap-2.5 phone:py-2.5 phone:pl-3.5 first:border-t-0 data-[index='0']:border-t-0"
            items={slots}
            getKey={({ routine, at }) => `${routine.id}:${at ?? ""}`}
            estimate={AGENDA_ROW_PX}
            render={({ routine: r, at }) => {
              const agent = agentName(around.agents, r.agentId)
              const status = statusOf(r.enabled, around.waiting.has(r.chatId))
              const hint = [agent, at === null && r.enabled ? whenOf(r, now, around.servers) : undefined, lastOf(r, now)].filter(Boolean).join(" · ")
              return (
                <>
                  {lane && <span className="w-14 flex-none text-fg-muted phone:w-11 phone:text-small">{at === null ? "" : hm(minutesOf(at))}</span>}
                  <AgentFace {...agentLook(around.agents, r.agentId)} size={28} />
                  <button type="button" className="flex min-w-0 flex-1 cursor-default self-stretch border-0 bg-transparent p-0 text-left [font:inherit] text-inherit" onClick={() => go(`/routines/${r.id}`)}>
                    <Lines className="justify-center">
                      <Lines.Title muted={!r.enabled} className="phone:line-clamp-2 phone:whitespace-normal">{r.name}</Lines.Title>
                      <Lines.Sub>{hint}</Lines.Sub>
                    </Lines>
                  </button>
                  {status === "waiting" && <Pill tone="warning"><ErrorIcon size={16} aria-hidden /> {t("routines.status.waiting")}</Pill>}
                  {status === "paused" && <Pill className="phone:hidden">{t("routines.status.paused")}</Pill>}
                  {/* On a phone these two are in the … and in a tap on the name. */}
                  {r.enabled && <Button variant="ghost" size="sm" className="phone:hidden" onPress={() => acts.run(r.id)}>{t("routines.runNow")}</Button>}
                  <Button variant="ghost" size="sm" className="phone:hidden" onPress={() => go(`/routines/${r.id}`)}>{t("flows.edit")}</Button>
                  <RoutineMenu routine={r} agent={agent} base={BASE} onRun={() => acts.run(r.id)} onHistory={() => acts.history(r.id)} onDelete={() => acts.askDelete(r)} />
                  <Switch isSelected={r.enabled} onChange={(on) => acts.toggle(r.id, on)} aria-label={t("routines.enabled", { name: r.name })}>{""}</Switch>
                </>
              )
            }}
          />
        </section>
      ))}
      {error && <Problem role="alert">{error}</Problem>}
    </Page>
  )
}

