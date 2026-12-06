// Routines as an agenda: timed ones by day, then what runs when something happens, on demand, and what is off. Each row:
// its time, its agent, name and hint, Run now, ⋯ and on/off.
import { AgentFace, Button, Page, Pill, Switch } from "@zorel/ui"
import { t } from "@zorel/i18n"
import { CircleAlert } from "lucide-react"
import { useNavigate } from "react-router"
import { VirtualRows } from "../../components/virtual-rows"
import { agenda, statusOf, type Group } from "./agenda"
import { RoutineMenu } from "./actions"
import { agentLook, agentName, type Around, type Routine } from "./data"
import { clock, DAY_MS, dayKey, weekdayDate } from "./dates"
import { lastOf, whenOf } from "./routine-text"

/** A row's height before it is measured (the list mounts only the rows in view once it is long). */
const AGENDA_ROW_PX = 64

const BASE = "" // HACK: the engine's address lives in the Rust shell; the copied call address carries only its path until the shell exposes it.

function groupTitle(g: Group, now: number): string {
  switch (g.kind) {
    case "day":
      return dayKey(g.at) === dayKey(now) ? t("routines.agenda.today") : dayKey(g.at) === dayKey(now + DAY_MS) ? t("routines.agenda.tomorrow") : weekdayDate(g.at)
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
    <Page className="rt-agenda">
      <p className="rt-muted">{t("routines.intro")}</p>
      {groups.map(({ group, slots }) => (
        <section key={`${group.kind}${group.kind === "day" ? group.at : ""}`} aria-label={groupTitle(group, now)}>
          <h2 className="rt-heading">{groupTitle(group, now)} <Pill>{slots.length}</Pill></h2>
          <VirtualRows
            list
            className="rt-card rt-list"
            rowClassName="rt-item"
            items={slots}
            getKey={({ routine, at }) => `${routine.id}:${at ?? ""}`}
            estimate={AGENDA_ROW_PX}
            render={({ routine: r, at }) => {
              const agent = agentName(around.agents, r.agentId)
              const status = statusOf(r.enabled, around.waiting.has(r.chatId))
              const hint = [agent, at === null && r.enabled ? whenOf(r, now, around.servers) : undefined, lastOf(r, now)].filter(Boolean).join(" · ")
              return (
                <>
                  {lane && <span className="rt-lane rt-muted">{at === null ? "" : clock(at)}</span>}
                  <AgentFace {...agentLook(around.agents, r.agentId)} size={28} />
                  <span className="rt-item-text">
                    <span className={`rt-trunc rt-name${r.enabled ? "" : " rt-muted"}`}>{r.name}</span>
                    <span className="rt-trunc rt-muted rt-small">{hint}</span>
                  </span>
                  {status === "waiting" && <Pill tone="warning"><CircleAlert size={12} aria-hidden /> {t("routines.status.waiting")}</Pill>}
                  {status === "paused" && <Pill>{t("routines.status.paused")}</Pill>}
                  {r.enabled && <Button variant="ghost" size="sm" onPress={() => acts.run(r.id)}>{t("routines.runNow")}</Button>}
                  <Button variant="ghost" size="sm" onPress={() => go(`/routines/${r.id}`)}>{t("flows.edit")}</Button>
                  <RoutineMenu routine={r} agent={agent} base={BASE} onRun={() => acts.run(r.id)} onHistory={() => acts.history(r.id)} onDelete={() => acts.askDelete(r)} />
                  <Switch isSelected={r.enabled} onChange={(on) => acts.toggle(r.id, on)} aria-label={t("routines.enabled", { name: r.name })}>{""}</Switch>
                </>
              )
            }}
          />
        </section>
      ))}
      {error && <p role="alert" className="rt-danger">{error}</p>}
    </Page>
  )
}

