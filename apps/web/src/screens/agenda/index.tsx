// Agenda (spec 031, the Doop frames "Agenda · Semana", "Reunião" and "Sem conta"): the person's own calendar, read from
// their calendar account (GET /api/agenda), with Zorel's routines as a lighter layer. Hoje, Semana or Mês; meetings are
// blue blocks that open a dialog, routine runs are muted blocks with the agent's face that open the routine. Above the
// grid, the next meeting in one strip with arrows and Join; under it, what the colours mean and which calendars show. Add and edit are one dialog; without an account a dialog offers
// to connect one.
import { formatDuration, t } from "@zorel/i18n"
import type { Meeting } from "@zorel/client"
import { Button, ContextMenu, cx, IconButton, Menu, type MenuEntry, Segmented, Spinner, usePhone } from "@zorel/ui"
import { Clock, Calendar, ChevronDown, ChevronUp, Info, Link, List, More, Plus, Warning } from "@zorel/icons"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useHiddenCalendars } from "./hidden-calendars"
import { useNavigate, useSearchParams } from "react-router"
import { engine } from "../../engine"
import { useScreenSearch } from "../../shell/screen-search"
import { FOOT, PeriodNav } from "../../components/period-nav"
import { TopBar } from "../../shell/top-bar"
import { useResource } from "../../state/resource"
import { MeetingAccountDialog, meetingAccountText } from "../browser/meeting-account-dialog"
import { usePref } from "../tasks/prefs"
import { Face } from "../tasks/task-row"
import { ActionToast, type ActionFeedback } from "../toast"
import { MAX_WINDOW_MS } from "./api"
import { clock, dayMonth, monthsTitle, monthTitle, weekdayDate } from "./format"
import { openExternal } from "./external"
import { useGoogleConnect } from "./google"
import { InstantMeeting } from "./instant-meeting"
import { Grid, Legend } from "./grid"
import { m } from "./messages"
import { DeleteMeetingDialog, meetingActions, type OpenMeetingMenu } from "./meeting-actions"
import { MeetingBotDialog, MeetingRequests } from "./meeting-bot"
import { mm } from "./meeting-bot-messages"
import { ConnectDialog, MeetingDetail, MeetingForm, PeopleStack, type Slot } from "./meeting-dialogs"
import { MonthGrid } from "./month"
import * as agenda from "./rules"
import { addDays, atMinutes, dayOf, daysBetween, startOfDay } from "./time"
import type { AgendaData, AgendaItem } from "./types"
import "../motion.css"

/** A line above the calendar, which itself runs from edge to edge. */
const NOTE = "not-phone:border-b not-phone:border-border not-phone:px-(--page-pad) not-phone:py-2"
const SPANS = ["day", "week", "month"] as const
const SHOWN = ["shown", "hidden"] as const

const minutesOfClock = (text: string): number => {
  const [h, mm] = text.split(":").map(Number)
  return (h ?? 0) * 60 + (mm ?? 0)
}

export default function Agenda() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const requests = params.get("requests")
  const [submitted, setSubmitted] = useState<Meeting | null>(null)
  const showRequests = (open: boolean, id?: string) => {
    const next = new URLSearchParams(params)
    if (open) next.set("requests", id ?? "")
    else next.delete("requests")
    setParams(next)
  }
  const phone = usePhone()
  const [span, setSpan] = usePref<(typeof SPANS)[number]>("zorel.agendaSpan", SPANS, phone ? "day" : "week")
  const [routinesPref, setRoutinesPref] = usePref<(typeof SHOWN)[number]>("zorel.agendaRoutines", SHOWN, "shown")
  const { hidden, toggle: toggleCalendar, isHidden } = useHiddenCalendars()
  const [offset, setOffset] = useState(0)
  const [slide, setSlide] = useState(0)
  const [strip, setStrip] = useState<string | null>(null)
  // Kept while another window loads: the grid draws only what falls in its days.
  const previous = useRef<AgendaData | null>(null)
  const [bot, setBot] = useState(false)
  const [signIn, setSignIn] = useState<"only" | "send">() // "send": the bot's own dialog comes next
  const [feedback, setFeedback] = useState<ActionFeedback>()
  const dismissFeedback = useCallback(() => setFeedback(undefined), [])
  const botSettings = useResource(() => engine.meetings.settings(), ["agenda"])
  const settings = botSettings.state.kind === "ready" ? botSettings.state.data : undefined
  const accountNeedsSignIn = settings?.accountNeedsSignIn === true
  const reloadBotSettings = botSettings.reload
  useEffect(() => {
    window.addEventListener("focus", reloadBotSettings)
    return () => window.removeEventListener("focus", reloadBotSettings)
  }, [reloadBotSettings])
  useEffect(() => {
    if (accountNeedsSignIn) setFeedback({ message: meetingAccountText("sessionNeedsSignIn"), tone: "error" })
  }, [accountNeedsSignIn])
  const needsSignIn = settings?.accountConfigured === false
  /** The server refused a bot because nobody is signed in: whoever can do it gets the sign-in at once. */
  const askSignIn = () => {
    reloadBotSettings()
    if (settings?.accountConfigured !== undefined) setSignIn("only")
  }
  const [detail, setDetail] = useState<AgendaItem | null>(null)
  const [menu, setMenu] = useState<{ item: AgendaItem; at: { x: number; y: number } } | null>(null)
  const [deleting, setDeleting] = useState<AgendaItem | null>(null)
  const openMenu: OpenMeetingMenu = (item, at) => setMenu({ item, at })
  const runAction = (item: AgendaItem, id: string) => {
    if (id === "edit") {
      setDetail(null)
      setForm({ item })
    } else if (id === "delete") {
      setDeleting(item)
    }
  }
  const [form, setForm] = useState<{ item: AgendaItem | null; slot?: Slot } | null>(null)
  const [connect, setConnect] = useState(false)
  const [instant, setInstant] = useState(false)
  // "Connect your calendar" is offered once per visit to the screen: each time it opens, not once per app session.
  const askedConnect = useRef(false)
  const now = Date.now()

  // The crew and the person's day: the faces of routine blocks, the usual day start and the quiet hours.
  const around = useResource(async () => {
    const [routines, agents, prefs] = await Promise.all([engine.tasks.routines(), engine.agents.list(), engine.tasks.preferences()])
    return { routines, agents, profile: prefs.timeProfile }
  }, ["routines", "agents"], "agenda.context")
  const crew = around.state.kind === "ready" ? around.state.data : null
  const dayStart = crew?.profile.dayStartMinutes ?? 9 * 60
  const quiet = useMemo(
    () => (crew?.profile.quietHours ? ([minutesOfClock(crew.profile.quietHours.from), minutesOfClock(crew.profile.quietHours.to)] as const) : null),
    [crew]
  )

  const from = agenda.windowStart(span, offset, now)
  const days = span === "month" ? daysBetween(dayOf(from), agenda.monthEnd(dayOf(from))) : agenda.SPAN_DAYS[span]
  const to = Math.min(startOfDay(addDays(dayOf(from), days)), from + MAX_WINDOW_MS)
  const { state, reload } = useResource(() => engine.agenda.list(from, to), ["agenda"], `agenda.window:${from}:${to}`)
  if (state.kind === "ready") previous.current = state.data
  const data = state.kind === "ready" ? state.data : previous.current

  useEffect(() => {
    if (requests === null && state.kind === "ready" && !state.reloading && state.data.account === null && !askedConnect.current) {
      askedConnect.current = true
      setConnect(true)
    }
  }, [requests, state])

  const googleCalendar = data?.account?.tasks !== undefined
  useEffect(() => {
    if (requests !== null || !googleCalendar) return
    const refreshVisible = () => {
      if (document.visibilityState === "visible") reload()
    }
    const timer = setInterval(refreshVisible, 60_000)
    document.addEventListener("visibilitychange", refreshVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener("visibilitychange", refreshVisible)
    }
  }, [requests, googleCalendar, reload])

  const google = useGoogleConnect(reload)
  const conferenceReady = useCallback((item: AgendaItem) => {
    setDetail((current) => current?.id === item.id ? item : current)
    reload()
  }, [reload])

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
  const [query, setQuery] = useState("")
  const search = useScreenSearch({ label: m("searchEvents"), value: query, onChange: setQuery, enabled: requests === null })
  const items = useMemo(() => (data?.items ?? []).filter((item) => item.kind !== "googleTask" && (showRoutines || item.kind !== "routine") && !isHidden(item) && agenda.matches(item, query)), [data, showRoutines, hidden, query])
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
  // A phone's title is short: the day heads under it already say the weekdays and the numbers.
  const range = {
    day: () => (phone ? dayMonth(from) : weekdayDate(from)),
    week: () => (phone ? monthsTitle(fromDay, addDays(fromDay, 6)) : `${dayMonth(from)} – ${dayMonth(atMinutes(addDays(fromDay, 6), 12 * 60) ?? from)}`),
    month: () => (phone ? monthsTitle(fromDay, fromDay) : monthTitle(fromDay))
  }[span]()

  const meetings = agenda.upcomingMeetings(items, now)
  const [, updateClock] = useState(0)
  const nextChange = meetings.reduce((delay, item) => Math.min(delay, item.end - now, item.start > now ? item.start - now : delay), 60_000)
  useEffect(() => {
    if (!meetings.length) return
    const timer = setTimeout(() => updateClock((n) => n + 1), nextChange)
    return () => clearTimeout(timer)
  }, [meetings.length, nextChange, now])
  const currentAccount = data?.account
  const isPartial = currentAccount?.primaryOnly
  const googleNotice = currentAccount && !currentAccount.error
    ? currentAccount.secondaryFailed ? m("secondaryFailed")
      : currentAccount.primaryOnly ? m("primaryOnly")
      : null
    : null

  const botDialog = bot && <MeetingBotDialog onSignInRequired={askSignIn} onClose={() => setBot(false)} onSent={(meeting) => {
    setSubmitted(meeting)
    setFeedback({ message: mm("sent") })
    setBot(false)
  }} />

  // The top bar's labels stay on one line; the quieter ones leave first when the bar is narrow, and the icon keeps the name.
  const authenticateLabel = meetingAccountText(accountNeedsSignIn ? "reauthenticateNotes" : "authenticate")
  const authenticate = needsSignIn && (
    <div className={cx(NOTE, "flex flex-none flex-wrap items-center gap-x-3 gap-y-1 text-small text-fg-secondary")}>
      <span className="inline-flex items-center gap-1.5" role="status"><Warning size={16} className="shrink-0 text-warning" aria-hidden />{meetingAccountText(accountNeedsSignIn ? "sessionNeedsSignIn" : "required")}</span>
      <Button size="xs" onPress={() => setSignIn("only")}>{authenticateLabel}</Button>
    </div>
  )

  // On a phone what is not a day, a week or a month waits under one "…".
  const needsAccount = !connect && state.kind === "ready" && state.data.account === null
  const calendars = account && !account.error && account.calendars?.length ? [{ key: "primary", name: account.email ?? account.connector }, ...account.calendars] : []
  const more: MenuEntry[] = [
    { id: "requests", label: mm("requests") },
    { id: "routines", label: t("agenda.showRoutines"), checked: showRoutines },
    ...calendars.map(({ key, name }) => ({ id: `calendar:${key}`, label: name, checked: !hidden.includes(key) })),
    ...(needsAccount ? [{ id: "connect", label: t("agenda.connectTitle"), disabled: google.busy }] : []),
  ]
  const onMore = (id: string) => {
    if (id === "requests") showRequests(true)
    else if (id === "routines") setRoutinesPref(showRoutines ? "hidden" : "shown")
    else if (id === "connect") setConnect(true)
    else toggleCalendar(id.slice("calendar:".length))
  }

  const newMeeting = (variant: "primary" | "secondary" = "primary") => (
    <Menu
      trigger={<Button variant={variant} className="shrink-0 whitespace-nowrap @max-[440px]/topbar:px-2" aria-label={t("agenda.newMeeting")}><Plus size={16} aria-hidden /><span className="@max-[560px]/topbar:hidden">{t("agenda.newMeeting")}</span><ChevronDown size={16} aria-hidden className="@max-[440px]/topbar:hidden" /></Button>}
      items={[
        { id: "now", label: m("startNow") },
        { id: "schedule", label: mm("schedule") },
        { id: "send", label: mm("send") }
      ]}
      onAction={(action) => {
        if (action === "now") setInstant(true)
        else if (action === "schedule") setForm({ item: null })
        else if (needsSignIn) setSignIn("send")
        else setBot(true)
      }}
    />
  )
  const meetingForms = (
    <>
      {form && <MeetingForm item={form.item} slot={form.slot} now={now} onClose={() => setForm(null)} onSaved={(item, showDetail) => {
        if (showDetail) {
          if (requests !== null) showRequests(false)
          setDetail(item)
        }
        reload()
      }} googleCalendar={googleCalendar} />}
      {instant && <InstantMeeting onClose={() => setInstant(false)} onCreated={reload} />}
      {botDialog}
      {signIn && settings && <MeetingAccountDialog onClose={() => setSignIn(undefined)} onSaved={(verified) => {
        setSignIn(undefined)
        if (signIn === "send") setBot(true)
        botSettings.setData({ ...settings, accountConfigured: true, accountNeedsSignIn: false })
        setFeedback({ message: meetingAccountText(verified ? "connected" : "sessionSavedUnverified") })
      }} />}
      {feedback && <ActionToast feedback={feedback} onClose={dismissFeedback} />}
    </>
  )

  if (requests !== null) return (
    <>
      <MeetingRequests selected={requests || null} submitted={submitted} onSelect={(id) => showRequests(true, id ?? undefined)} onCalendar={() => showRequests(false)}
        onSignInRequired={askSignIn} onRetried={(meeting) => {
          setSubmitted(meeting)
          setFeedback({ message: mm("sent") })
          showRequests(true, meeting.id)
        }} newMeeting={newMeeting(requests ? "secondary" : "primary")} />
      {meetingForms}
    </>
  )

  return (
    <div className="relative flex h-full min-h-0 flex-col phone:gap-2 phone:px-(--page-pad) phone:pt-4 phone:pb-4">
      <TopBar title={phone ? range.charAt(0).toUpperCase() + range.slice(1) : t("agenda.title")}>
        <PeriodNav range={phone ? undefined : range.charAt(0).toUpperCase() + range.slice(1)} labels={labels} today={!phone || offset !== 0 ? t("agenda.today") : undefined} onMove={move}>
          {state.kind === "loading" && <span className="ml-1 inline-flex animate-appear opacity-0"><Spinner label={t("common.loading")} /></span>}
        </PeriodNav>
        {search.button}
        <Segmented
          label={t("agenda.view")}
          options={[
            { id: "day", label: t("period.day") },
            { id: "week", label: t("agenda.week") },
            { id: "month", label: m("month") }
          ]}
          value={span}
          onChange={(id) => {
            setSpan(id as (typeof SPANS)[number])
            move(0)
          }}
        />
        {phone && <Menu trigger={<IconButton icon={More} label={t("common.more")} />} items={more} onAction={onMore} />}
        {!phone && <Button variant="ghost" className="shrink-0 whitespace-nowrap @max-[440px]/topbar:px-2" aria-label={mm("requests")} onPress={() => showRequests(true)}><List size={16} aria-hidden /><span className="@max-[1150px]/topbar:hidden">{mm("requests")}</span></Button>}
        {newMeeting()}
      </TopBar>
      {search.bar}
      {authenticate}

      {meetings.length > 0 && (
        <div className={cx("flex flex-none flex-wrap items-center gap-x-4 gap-y-1", NOTE)}>
          <Strip meetings={meetings} id={strip} now={now} onId={setStrip} onOpen={setDetail} />
        </div>
      )}

      {account?.error && (
        <div className={cx(NOTE, "flex flex-none flex-wrap items-center gap-x-3 gap-y-1 text-small text-fg-secondary")}>
          <span className="flex min-w-0 items-start gap-1.5 wrap-anywhere" role="alert"><Warning size={16} className="mt-0.5 shrink-0 text-danger" aria-hidden />{m("accountFailed", { name: account.connector })}</span>
          <span className="flex flex-none gap-1.5">
            <Button size="xs" isDisabled={state.kind === "loading" || (state.kind === "ready" && state.reloading)} onPress={reload}>{t("common.retry")}</Button>
            {googleCalendar && <Button size="xs" isDisabled={google.busy} onPress={() => void google.start(true)}>{m("reconnect")}</Button>}
          </span>
        </div>
      )}

      {google.state.kind === "limited" ? (
        <div className={cx(NOTE, "flex flex-none flex-wrap items-center gap-x-3 gap-y-1 text-small text-fg-muted")}>
          <span className="inline-flex items-center gap-1.5" role="status"><Info size={14} className="shrink-0" aria-hidden />{m("cloudCalendarLimited")}</span>
          {google.configureClient && <Button variant="ghost" size="xs" onPress={google.configureClient}>{t("google.client")}</Button>}
        </div>
      ) : googleNotice && (
        <div className={cx(NOTE, "flex flex-none flex-wrap items-center gap-x-3 gap-y-1 text-small text-fg-muted")}>
          <span className="inline-flex items-center gap-1.5" role="status"><Info size={14} className="shrink-0" aria-hidden />{googleNotice}</span>
          {isPartial && <Button variant="ghost" size="xs" isDisabled={google.busy} onPress={() => void google.start(true)}>{m("reconnect")}</Button>}
        </div>
      )}

      {span === "month" ? (
        <MonthGrid month={fromDay} today={dayOf(now)} items={items} onPick={pick} onMenu={openMenu} onDay={goToDay} />
      ) : (
        <Grid from={from} days={days} items={items} face={face} dayStart={dayStart} quiet={quiet} now={now} onPick={pick} onMenu={openMenu} onSlot={(slot) => setForm({ item: null, slot })} slide={slide} slideKey={`${span}-${offset}`} />
      )}
      {!phone && (
        <div className={FOOT}>
          <Legend routines={showRoutines} />
            <div className="ml-auto flex min-w-0 items-center gap-1 text-small text-fg-muted">
              {account && !account.error && (account.calendars?.length ? (
                <Menu
                  trigger={<Button variant="ghost" size="sm" className="shrink-0 whitespace-nowrap"><Calendar size={16} aria-hidden />{t("agenda.account", { name: account.connector })}<ChevronDown size={16} aria-hidden /></Button>}
                  items={[{ id: "primary", label: account.email ?? account.connector, checked: !hidden.includes("primary") }, ...account.calendars.map(({ key, name }) => ({ id: key, label: name, checked: !hidden.includes(key) }))]}
                  onAction={(key) => toggleCalendar(String(key))}
                />
              ) : (
                <span className="flex min-w-0 items-center gap-1.5 px-2" title={account.connector}>
                  <Calendar size={16} className="shrink-0" aria-hidden />
                  <span className="truncate">{t("agenda.account", { name: account.connector })}</span>
                </span>
              ))}
              {needsAccount && (
                <Button size="sm" className="shrink-0 whitespace-nowrap" isDisabled={google.busy} onPress={() => setConnect(true)}>{t("agenda.connectTitle")}</Button>
              )}
              <Menu
                trigger={
                  <Button variant="ghost" size="sm" className="shrink-0 whitespace-nowrap">
                    <Clock size={16} aria-hidden />
                    {t(showRoutines ? "agenda.routinesShown" : "agenda.routinesHidden")}
                    <ChevronDown size={16} aria-hidden />
                  </Button>
                }
                items={[{ id: "toggle", label: t("agenda.showRoutines"), checked: showRoutines }]}
                onAction={() => setRoutinesPref(showRoutines ? "hidden" : "shown")}
              />
            </div>
        </div>
      )}
      {state.kind === "failed" && (
        <div className={cx("flex items-center gap-3 text-body text-danger", NOTE)} role="alert">
          <span>{t("agenda.loadFailed")}</span>
          <Button size="sm" onPress={reload}>
            {t("common.retry")}
          </Button>
        </div>
      )}

      {detail && !deleting && (
        <MeetingDetail
          item={detail}
          account={accountName}
          now={now}
          onConference={googleCalendar ? conferenceReady : undefined}
          onSignInRequired={askSignIn}
          onBotSent={(meeting) => {
            setDetail(null)
            setSubmitted(meeting)
            setFeedback({ message: mm("sent") })
            showRequests(true, meeting.id)
          }}
          googleCalendar={googleCalendar}
          onAction={(id) => runAction(detail, id)}
          onClose={() => setDetail(null)}
        />
      )}
      {menu && (
        <ContextMenu at={menu.at} label={m("eventActions")} entries={meetingActions(menu.item, googleCalendar)}
          onAction={(id) => runAction(menu.item, id)} onClose={() => setMenu(null)} />
      )}
      {deleting && (
        <DeleteMeetingDialog item={deleting} onClose={() => setDeleting(null)} onDone={() => {
          setDetail((current) => current?.id === deleting.id ? null : current)
          setDeleting(null)
          reload()
        }} />
      )}
      {connect && <ConnectDialog onConnect={() => void google.start()} onClose={() => setConnect(false)} />}
      {google.dialog}
      {google.feedback}
      {meetingForms}
    </div>
  )
}

/** The next meeting in one quiet line: arrows to the one before and after, when it is, its title, where the call is, who is in it, and Join. */
function Strip({ meetings, id, now, onId, onOpen }: { meetings: AgendaItem[]; id: string | null; now: number; onId: (id: string) => void; onOpen: (item: AgendaItem) => void }) {
  const found = id ? meetings.findIndex((x) => x.id === id) : -1
  const at = Math.max(found, 0)
  if (meetings.length === 0) return null
  const item = meetings[at]!
  const until = agenda.until(item, now)
  const when = { now: () => t("agenda.now"), in: () => t("agenda.in", { time: formatDuration(Math.ceil((until as { ms: number }).ms / 60_000) * 60_000) }), on: () => dayMonth(item.start) }[until.kind]()
  const [before, after] = [meetings[agenda.step(at, meetings.length, -1)]!, meetings[agenda.step(at, meetings.length, 1)]!]
  return (
    <div className="flex min-h-(--control-h) min-w-0 max-w-full items-center gap-3 text-small whitespace-nowrap phone:basis-full phone:flex-wrap phone:gap-y-0" data-testid="agenda-strip">
      <span className="-mr-1 -ml-1.5 flex">
        <IconButton icon={ChevronUp} label={t("agenda.prevMeeting")} size="sm" isDisabled={at === 0} onPress={() => onId(before.id)} />
        <IconButton icon={ChevronDown} label={t("agenda.nextMeeting")} size="sm" isDisabled={at + 1 >= meetings.length} onPress={() => onId(after.id)} />
      </span>
      <span className="flex-none text-fg-muted tabular-nums">{`${when} · ${clockRange(item)}`}</span>
      <button type="button" className="min-w-0 cursor-default truncate border-0 bg-transparent p-0 font-[inherit] font-semibold text-[length:inherit] text-inherit hover:underline phone:order-first phone:min-h-11 phone:basis-[calc(100%-7rem)] phone:text-left phone:text-body" onClick={() => onOpen(item)}>
        {item.title}
      </button>
      {item.link && (
        <span className="flex flex-none items-center gap-1.5 text-fg-muted phone:hidden">
          <Link size={16} aria-hidden />
          {agenda.linkName(item.link)}
        </span>
      )}
      <span className="contents phone:hidden"><PeopleStack item={item} /></span>
      {item.link && agenda.isOpenable(item.link) && (
        <Button size="sm" className="phone:order-first phone:ml-auto phone:h-11" onPress={() => void openExternal(agenda.linkUrl(item.link!))}>
          {t("agenda.joinShort")}
        </Button>
      )}
    </div>
  )
}

const clockRange = (item: AgendaItem) => `${clock(item.start)}–${clock(item.end)}`
