// Agenda (spec 031, the Doop frames "Agenda · Semana", "Reunião" and "Sem conta"): the person's own calendar, read from
// their calendar account (GET /api/agenda), with Zorel's routines as a lighter layer. Hoje, Semana or Mês; meetings are
// blue blocks that open a dialog, routine runs are muted blocks with the agent's face that open the routine. Above the
// grid, the next meeting in one strip with arrows and Join. Add and edit are one dialog; without an account a dialog offers
// to connect one.
import { t } from "@zorel/i18n"
import { Button, IconButton, Menu, Segmented, Skeleton } from "@zorel/ui"
import { AlarmClock, Calendar, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Link as LinkIcon, Plus } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useNavigate } from "react-router"
import { engine } from "../../engine"
import { TopBar } from "../../shell/top-bar"
import { useResource } from "../../state/resource"
import { usePref } from "../tasks/prefs"
import { Face } from "../tasks/task-row"
import { MAX_WINDOW_MS } from "./api"
import { clock, dayMonth, monthTitle, weekdayDate } from "./format"
import { formatDuration } from "@zorel/i18n"
import { openExternal } from "./external"
import { useGoogleConnect } from "./google"
import { Grid, Legend } from "./grid"
import { m } from "./messages"
import { ConnectDialog, MeetingDetail, MeetingForm, PeopleStack, type Slot } from "./meeting-dialogs"
import { MonthGrid } from "./month"
import * as agenda from "./rules"
import { addDays, atMinutes, dayOf, daysBetween, startOfDay } from "./time"
import type { AgendaData, AgendaItem } from "./types"
import "./agenda.css"

const SPANS = ["day", "week", "month"] as const
const SHOWN = ["shown", "hidden"] as const

type Loaded = { kind: "loading" } | { kind: "ready"; data: AgendaData } | { kind: "failed" }

const minutesOfClock = (text: string): number => {
  const [h, mm] = text.split(":").map(Number)
  return (h ?? 0) * 60 + (mm ?? 0)
}

export default function Agenda() {
  const navigate = useNavigate()
  const [span, setSpan] = usePref<(typeof SPANS)[number]>("zorel.agendaSpan", SPANS, "week")
  const [routinesPref, setRoutinesPref] = usePref<(typeof SHOWN)[number]>("zorel.agendaRoutines", SHOWN, "shown")
  const [offset, setOffset] = useState(0)
  const [slide, setSlide] = useState(0)
  const [strip, setStrip] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  const [loaded, setLoaded] = useState<Loaded>({ kind: "loading" })
  const [detail, setDetail] = useState<AgendaItem | null>(null)
  const [form, setForm] = useState<{ item: AgendaItem | null; slot?: Slot } | null>(null)
  const [connect, setConnect] = useState(false)
  // "Connect your calendar" is offered once per visit to the screen: each time it opens, not once per app session.
  const askedConnect = useRef(false)
  const now = Date.now()

  // The crew and the person's day: the faces of routine blocks, the usual day start and the quiet hours.
  const around = useResource(async () => {
    const [routines, agents, prefs] = await Promise.all([engine.tasks.routines(), engine.agents.list(), engine.tasks.preferences()])
    return { routines, agents, profile: prefs.timeProfile }
  }, ["routines", "agents"])
  const crew = around.state.kind === "ready" ? around.state.data : null
  const dayStart = crew?.profile.dayStartMinutes ?? 9 * 60
  const quiet = useMemo(
    () => (crew?.profile.quietHours ? ([minutesOfClock(crew.profile.quietHours.from), minutesOfClock(crew.profile.quietHours.to)] as const) : null),
    [crew]
  )

  const from = agenda.windowStart(span, offset, now)
  const days = span === "month" ? daysBetween(dayOf(from), agenda.monthEnd(dayOf(from))) : agenda.SPAN_DAYS[span]
  const reload = useCallback(() => setTick((n) => n + 1), [])

  // Reads the shown days; a slow answer for a window the person left never replaces the current one.
  useEffect(() => {
    let live = true
    setLoaded({ kind: "loading" })
    const to = Math.min(startOfDay(addDays(dayOf(from), days)), from + MAX_WINDOW_MS)
    engine.agenda
      .list(from, to)
      .then((data) => live && setLoaded({ kind: "ready", data }))
      .catch((error) => {
        console.error("agenda:", error)
        if (live) setLoaded({ kind: "failed" })
      })
    return () => {
      live = false
    }
  }, [from, days, tick])

  const data = loaded.kind === "ready" ? loaded.data : null
  useEffect(() => {
    if (data && data.account === null && !askedConnect.current) {
      askedConnect.current = true
      setConnect(true)
    }
  }, [data])

  const google = useGoogleConnect(reload)

  const move = (delta: number) => {
    setSlide(Math.sign(delta))
    setOffset((o) => (delta === 0 ? 0 : o + delta))
    setStrip(null)
  }
  const goToDay = (day: string) => {
    setSpan("day")
    setSlide(0)
    setOffset(daysBetween(dayOf(now), day))
  }

  const showRoutines = routinesPref === "shown"
  const items = useMemo(() => (data?.items ?? []).filter((i) => showRoutines || i.kind === "meeting"), [data, showRoutines])
  const account = data?.account ?? null
  const accountName = account ? { name: account.connector, email: account.email } : null

  const pick = (item: AgendaItem) => (item.routineId ? navigate(`/routines/${encodeURIComponent(item.routineId)}`) : setDetail(item))
  const face = (item: AgendaItem) => {
    const routine = crew?.routines.find((r) => r.id === item.routineId)
    return routine && crew ? <Face agents={crew.agents} id={routine.agentId} size={14} /> : null
  }

  const labels: [string, string] = {
    day: [t("agenda.prevDay"), t("agenda.nextDay")] as [string, string],
    week: [t("agenda.prevWeek"), t("agenda.nextWeek")] as [string, string],
    month: [m("prevMonth"), m("nextMonth")] as [string, string]
  }[span]
  const fromDay = dayOf(from)
  const range = {
    day: () => weekdayDate(from),
    week: () => `${dayMonth(from)} – ${dayMonth(atMinutes(addDays(fromDay, 6), 12 * 60) ?? from)}`,
    month: () => monthTitle(fromDay)
  }[span]()

  const meetings = agenda.meetings(items)
  const accountLine = account?.error ? { text: t("agenda.accountError", { error: account.error }), bad: true } : account ? { text: t("agenda.account", { name: account.connector }), bad: false } : null

  return (
    <div className="agenda-screen">
      <TopBar title={t("agenda.title")}>
        <Segmented
          label={t("agenda.view")}
          options={[
            { id: "day", label: t("agenda.today") },
            { id: "week", label: t("agenda.week") },
            { id: "month", label: m("month") }
          ]}
          value={span}
          onChange={(id) => {
            setSpan(id as (typeof SPANS)[number])
            move(0)
          }}
        />
        <Button variant="primary" onPress={() => setForm({ item: null })}>
          <Plus size={16} strokeWidth={1.6} aria-hidden />
          {t("agenda.newMeeting")}
        </Button>
      </TopBar>

      <div className="agenda-toolbar">
        <div className="agenda-nav">
          <IconButton icon={ChevronLeft} label={labels[0]} onPress={() => move(-1)} />
          <IconButton icon={ChevronRight} label={labels[1]} onPress={() => move(1)} />
          <Button size="xs" className="agenda-today-button" onPress={() => move(0)}>
            {t("agenda.today")}
          </Button>
          <span className="agenda-range" key={`range-${offset}-${span}`}>
            {range}
          </span>
        </div>
        <div className="agenda-account">
          {accountLine && (
            <span className={accountLine.bad ? "agenda-problem" : ""}>
              <Calendar size={14} strokeWidth={1.6} aria-hidden /> {accountLine.text}
            </span>
          )}
          <Menu
            trigger={
              <Button size="xs" className="agenda-routines-button">
                <AlarmClock size={16} strokeWidth={1.6} aria-hidden />
                {t(showRoutines ? "agenda.routinesShown" : "agenda.routinesHidden")}
                <ChevronDown size={14} aria-hidden />
              </Button>
            }
            items={[{ id: "toggle", label: `${showRoutines ? "✓ " : ""}${t("agenda.showRoutines")}` }]}
            onAction={() => setRoutinesPref(showRoutines ? "hidden" : "shown")}
          />
        </div>
      </div>

      {google.state.kind === "waiting" && (
        <p className="agenda-note" role="status">
          {m("waitingGoogle")}
        </p>
      )}
      {google.state.kind === "failed" && (
        <p className="agenda-problem" role="alert">
          {google.state.message}
        </p>
      )}

      <Strip meetings={meetings} id={strip} now={now} onId={setStrip} onOpen={setDetail} />

      {loaded.kind === "loading" && <Skeleton rows={4} label={t("common.loading")} />}
      {span === "month" ? (
        <MonthGrid month={fromDay} today={dayOf(now)} items={items} onPick={pick} onDay={goToDay} />
      ) : (
        <Grid from={from} days={days} items={items} face={face} dayStart={dayStart} quiet={quiet} now={now} onPick={pick} onSlot={(slot) => setForm({ item: null, slot })} slide={slide} slideKey={`${span}-${offset}`} />
      )}
      <Legend routines={showRoutines} />
      {loaded.kind === "failed" && (
        <div className="agenda-problem agenda-failed" role="alert">
          <span>{t("agenda.loadFailed")}</span>
          <Button size="sm" onPress={reload}>
            {t("common.retry")}
          </Button>
        </div>
      )}

      {detail && (
        <MeetingDetail
          item={detail}
          account={accountName}
          now={now}
          onEdit={(item) => (setDetail(null), setForm({ item }))}
          onClose={() => setDetail(null)}
        />
      )}
      {form && <MeetingForm item={form.item} slot={form.slot} now={now} onClose={() => setForm(null)} onSaved={reload} />}
      {connect && <ConnectDialog onConnect={() => void google.start()} onClose={() => setConnect(false)} />}
      {google.dialog}
    </div>
  )
}

/** The next meeting in one strip: arrows to the one before and after, when it is, its title, where the call is, who is in it, and Join. */
function Strip({ meetings, id, now, onId, onOpen }: { meetings: AgendaItem[]; id: string | null; now: number; onId: (id: string) => void; onOpen: (item: AgendaItem) => void }) {
  const found = id ? meetings.findIndex((x) => x.id === id) : -1
  const at = found >= 0 ? found : agenda.current(meetings, now)
  if (at === null) return null
  const item = meetings[at]!
  const until = agenda.until(item, now)
  const when = { now: () => t("agenda.now"), in: () => t("agenda.in", { time: formatDuration(Math.ceil((until as { ms: number }).ms / 60_000) * 60_000) }), on: () => dayMonth(item.start) }[until.kind]()
  const [before, after] = [meetings[agenda.step(at, meetings.length, -1)]!, meetings[agenda.step(at, meetings.length, 1)]!]
  return (
    <div className="agenda-strip" data-testid="agenda-strip">
      <span className="agenda-strip-arrows">
        <IconButton icon={ChevronUp} label={t("agenda.prevMeeting")} isDisabled={at === 0} onPress={() => onId(before.id)} />
        <IconButton icon={ChevronDown} label={t("agenda.nextMeeting")} isDisabled={at + 1 >= meetings.length} onPress={() => onId(after.id)} />
      </span>
      <span className="agenda-strip-when">{`${when} · ${clockRange(item)}`}</span>
      <button type="button" className="agenda-strip-title" onClick={() => onOpen(item)}>
        {item.title}
      </button>
      {item.link && (
        <span className="agenda-strip-link">
          <LinkIcon size={14} strokeWidth={1.6} aria-hidden />
          {agenda.linkName(item.link)}
        </span>
      )}
      <PeopleStack item={item} />
      {item.link && agenda.isOpenable(item.link) && (
        <Button size="sm" className="agenda-join" onPress={() => void openExternal(agenda.linkUrl(item.link!))}>
          {t("agenda.joinShort")}
        </Button>
      )}
    </div>
  )
}

const clockRange = (item: AgendaItem) => `${clock(item.start)}–${clock(item.end)}`
