// Agenda's dialogs: a meeting's detail, New meeting / Edit (one form), and "Connect your calendar" for a person with no
// calendar account. A save the calendar refuses keeps its dialog open with the calendar's own words.
import { meetingKey, type Meeting } from "@zorel/client"
import { formatDuration, t } from "@zorel/i18n"
import { Button, DatePicker, Dialog, DialogActions, DialogForm, DialogHeader, Field, IconButton, Menu, Note, Select, Spinner, Switch, cx } from "@zorel/ui"
import { Agent, AlignLeft, ArrowUpRight, Calendar, Clock, Close, Globe, Link, Lock, More, People, Pin, Plus, Repeat, type ZIcon } from "@zorel/icons"
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react"
import { engine } from "../../engine"
import { refusalMessage } from "./api"
import { openExternal } from "./external"
import { meetingActions } from "./meeting-actions"
import { clock, daySpan, hm, weekdayDate } from "./format"
import { mm } from "./meeting-bot-messages"
import { useMeetingBotStart } from "./meeting-bot-start"
import { MeetingRecurrence, initialRecurrence, recurrenceValue } from "./meeting-recurrence"
import { m } from "./messages"
import * as agenda from "./rules"
import { addDays, dayOf, minutesOf, systemZone, type Day } from "./time"
import type { AgendaItem } from "./types"

const PageEditor = lazy(() => import("../memory/page-editor").then(({ PageEditor }) => ({ default: PageEditor })))
const DESCRIPTION_LIMIT = 8192
const GUEST_LIMIT = 100
const descriptionHtml = (value: string) => /<\/?(?:a|b|blockquote|br|code|div|em|h[1-6]|i|li|ol|p|pre|span|strong|u|ul)(?=\s|\/?>)/i.test(value) ? value : undefined

function InviteDescription({ value, editable, autoFocus, onChange }: { value: string; editable: boolean; autoFocus?: boolean; onChange?: (markdown: string, html: string) => void }) {
  const html = descriptionHtml(value)
  return (
    <div className={cx("min-w-0 wrap-anywhere [&_.mem-prose]:p-2! [&_.mem-toolbar]:flex-wrap",
      editable ? "[&_.mem-prose]:min-h-16! [&_.mem-prose]:max-h-40 [&_.mem-prose]:overflow-auto" : "[&_.mem-prose]:min-h-0! [&_.mem-editor]:border-0 [&_.mem-editor]:bg-transparent")}>
      <Suspense fallback={<Spinner label={t("common.loading")} />}>
        <PageEditor markdown={html ? "" : value} html={html} label={m("description")} editable={editable} autoFocus={autoFocus} emitInitialChange={false}
          onChange={onChange && ((markdown, editor) => onChange(markdown, editor.isEmpty ? "" : editor.getHTML()))} />
      </Suspense>
    </div>
  )
}

export function MeetingHeader({ title, actions, onClose }: { title: ReactNode; actions?: ReactNode; onClose: () => void }) {
  return <DialogHeader title={title} actions={actions} closeLabel={t("common.close")} onClose={onClose} />
}

/** Keep the icon centred on the first line, even when a row grows. */
function MeetingRow({ icon: Icon, children }: { icon?: ZIcon; children: ReactNode }) {
  return (
    <div className="grid min-w-0 grid-cols-[1rem_minmax(0,1fr)] items-start gap-3">
      <span className="grid h-(--field-h) place-items-center text-fg-muted" aria-hidden>{Icon && <Icon size={16} />}</span>
      {children}
    </div>
  )
}

function MeetingFooter({ children }: { children: ReactNode }) {
  return <DialogActions className="border-t border-border pt-3">{children}</DialogActions>
}

const ROW_VALUE = "min-w-0 py-2 text-body leading-body wrap-anywhere"
const INLINE_INPUT = "min-w-0 border-transparent bg-transparent px-1 @min-[17rem]:px-2 placeholder:text-fg-muted data-[hovered]:bg-hover data-[focused]:bg-field"
const FULL_SELECT = "min-w-0 [&>button]:w-full [&>button]:min-w-0 [&_.zr-select-value_.zr-menu-label]:truncate"
const timeZones = () => [...new Set([systemZone(), "UTC", ...(Intl.supportedValuesOf?.("timeZone") ?? [])])].map((id) => ({ id, label: id.replaceAll("_", " ") }))


// ---- people ----------------------------------------------------------------------------------------------------

const initials = (name: string) => (name.trim().split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?")

/** The first three people as overlapping initials, and +n for the rest. */
export function PeopleStack({ item }: { item: AgendaItem }) {
  const people = item.people ?? []
  if (people.length === 0) return null
  return (
    <span className="inline-flex flex-none items-center" aria-hidden>
      {people.slice(0, 3).map((who) => (
        <span key={who.email} className="ml-1 inline-flex size-5 items-center justify-center rounded-full border border-surface bg-bg-control-hover text-label font-semibold first:ml-0">
          {initials(who.name ?? who.email)}
        </span>
      ))}
      {people.length > 3 && <span className="ml-1.5 text-small text-fg-muted">+{people.length - 3}</span>}
    </span>
  )
}

interface MeetingGuestsProps {
  people: readonly string[]
  draft: string
  error?: string
  busy: boolean
  onChange: (email: string) => void
  onAdd: () => void
  onRemove: (email: string) => void
}

function MeetingGuests({ people, draft, error, busy, onChange, onAdd, onRemove }: MeetingGuestsProps) {
  const list = useRef<HTMLUListElement>(null)
  const previousCount = useRef(people.length)
  useEffect(() => {
    const node = list.current
    if (node && people.length > previousCount.current) node.scrollTop = node.scrollHeight
    previousCount.current = people.length
  }, [people.length])

  return (
    <div className="grid min-w-0 gap-1">
      <Field label={t("agenda.fieldPeople")} hideLabel placeholder={m("peoplePlaceholder")} value={draft} onChange={onChange}
        inputMode="email" autoComplete="off" inputClassName={cx(INLINE_INPUT, "pr-10")}
        error={error} isDisabled={busy} onKeyDown={(event) => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing) {
            event.preventDefault()
            onAdd()
          }
        }}
        action={<IconButton icon={Plus} label={m("addGuest")} size="xs" isDisabled={busy || !draft.trim()} onPress={onAdd} />} />
      {people.length > 0 && (
        // biome-ignore lint/a11y/noRedundantRoles: Safari drops list semantics with list-style: none.
        <ul ref={list} role="list" aria-label={m("guestList")} tabIndex={people.length > 4 ? 0 : undefined}
          className="m-0 max-h-[min(9rem,33dvh)] list-none overflow-y-auto overscroll-contain rounded-item border border-border p-1 pr-2">
          {people.map((email) => (
            <li key={email} className="flex min-w-0 items-center gap-2 rounded-tag px-2 py-0.5 hover:bg-hover">
              <span className="min-w-0 flex-1 truncate text-small" title={email}>{email}</span>
              <IconButton icon={Close} label={m("removeGuest", { email })} size="xs" isDisabled={busy} onPress={() => onRemove(email)} />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// ---- detail ----------------------------------------------------------------------------------------------------

interface DetailProps {
  item: AgendaItem
  /** The calendar account's name and address. */
  account: { name: string; email: string | null } | null
  now: number
  googleCalendar: boolean
  onAction: (id: string) => void
  onBotSent: (meeting: Meeting) => void
  onSignInRequired: () => void
  onConference?: (item: AgendaItem) => void
  onClose: () => void
}

/** A meeting's detail: when, where the call is, who is in it and what they answered, Edit and Join the call. */
export function MeetingDetail({ item, account, now, googleCalendar, onAction, onBotSent, onSignInRequired, onConference, onClose }: DetailProps) {
  const bot = useMeetingBotStart(onBotSent, onSignInRequired)
  const [creating, setCreating] = useState(false)
  const [pending, setPending] = useState(item.meetPending === true)
  const [problem, setProblem] = useState<string | null>(null)
  const id = item.id

  const receive = (result: Awaited<ReturnType<typeof engine.agenda.meetingConference>>) => {
    setPending(result.status === "pending")
    if (result.status === "ready") onConference?.(result.item)
    if (result.status === "failed") setProblem(m("meetLinkFailed"))
  }

  useEffect(() => {
    if (!pending) return
    let cancelled = false
    let checks = 0
    let timer: ReturnType<typeof setTimeout>
    const poll = async () => {
      const result = await engine.agenda.meetingConference(id).catch(() => undefined)
      if (cancelled) return
      if (result && result.status !== "pending") {
        setPending(false)
        if (result.status === "ready") onConference?.(result.item)
        else setProblem(m("meetLinkFailed"))
      } else if (++checks < 10) {
        timer = setTimeout(poll, 2000)
      } else {
        setPending(false)
        setProblem(m("meetStillPending"))
      }
    }
    timer = setTimeout(poll, 1000)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [id, onConference, pending])

  const createLink = async () => {
    if (creating || pending) return
    setCreating(true)
    setProblem(null)
    try {
      receive(await engine.agenda.addMeetingConference(id))
    } catch (error) {
      setProblem(refusalMessage(error) ?? m("meetLinkFailed"))
    } finally {
      setCreating(false)
    }
  }

  let when = `${weekdayDate(item.start)} · ${clock(item.start)}–${clock(item.end)}`
  const until = agenda.until(item, now)
  if (item.dateRange) when = `${daySpan(item.dateRange.start, addDays(item.dateRange.end, -1))} · ${m(item.kind === "googleTask" ? "googleTask" : "allDay")}`
  const startsIn = !item.dateRange && until.kind === "in"
    ? t("agenda.starts", { time: formatDuration(Math.ceil(until.ms / 60_000) * 60_000) })
    : null
  const says = (item.people ?? []).map((who) => {
    const name = account?.email === who.email ? t("agenda.you") : (who.name ?? who.email)
    const answer = who.answer ? agenda.answerKey(who.answer) : null
    return answer ? `${name}: ${t(`agenda.answer.${answer}`)}` : name
  })
  const link = item.link
  const actions = meetingActions(item, googleCalendar)
  // Whose calendar it is: its name, and the account it belongs to underneath, for every event.
  const calendarName = item.calendarName ?? account?.name
  const calendarAccount = account?.email && account.email !== calendarName ? account.email : null
  const join = !!link && agenda.isOpenable(link)
  const botLink = link && meetingKey(link) ? link : undefined
  const canGenerate = onConference && !item.readOnly && !link
  return (
    <Dialog title={item.title} isOpen onClose={onClose} header={(title) => (
      <MeetingHeader title={title} onClose={onClose} actions={actions.length > 0 && (
        <Menu trigger={<IconButton icon={More} label={m("eventActions")} />} items={actions} onAction={onAction} />
      )} />
    )}>
      <div className="grid min-w-0">
        <MeetingRow icon={Clock}>
          <div className={ROW_VALUE}>
            <span className="font-medium tabular-nums">{when}</span>
            {startsIn && <p className="m-0 text-small leading-small text-fg-muted">{startsIn}</p>}
          </div>
        </MeetingRow>
        {link && <MeetingRow icon={Link}><span className={ROW_VALUE}>{link.replace(/^https?:\/\//, "")}</span></MeetingRow>}
        {item.location && <MeetingRow icon={Pin}><span className={ROW_VALUE}>{item.location}</span></MeetingRow>}
        {says.length > 0 && <MeetingRow icon={People}><span className={ROW_VALUE}>{says.join(", ")}</span></MeetingRow>}
        {item.description && <MeetingRow icon={AlignLeft}><InviteDescription value={item.description} editable={false} /></MeetingRow>}
        {calendarName && (
          <MeetingRow icon={Calendar}>
            <div className={ROW_VALUE}>
              <span>{calendarName}</span>
              {calendarAccount && <p className="m-0 text-small leading-small text-fg-muted">{calendarAccount}</p>}
            </div>
          </MeetingRow>
        )}
      </div>
      {problem && <Note tone="danger" className="py-0">{problem}</Note>}
      {bot.error && <Note tone="danger" className="py-0">{bot.error}</Note>}
      {(botLink || canGenerate || join) && (
        <MeetingFooter>
          {botLink && <Button isDisabled={bot.busy} onPress={() => void bot.start(botLink, item.title)}>
            <Agent size={16} aria-hidden />{mm(bot.busy ? "sending" : "send")}
          </Button>}
          {canGenerate && (
            <Button className="h-auto min-h-(--control-h) py-2 leading-small" variant="primary" isDisabled={creating || pending} onPress={() => void createLink()}>
              <Link size={16} className="shrink-0" aria-hidden />{creating || pending ? m("meetPending") : m("createMeetLink")}
            </Button>
          )}
          {join && (
            <Button variant="primary" onPress={() => void openExternal(agenda.linkUrl(link))}>
              <ArrowUpRight size={16} aria-hidden />{t("agenda.join")}
            </Button>
          )}
        </MeetingFooter>
      )}
    </Dialog>
  )
}

// ---- new meeting / edit ----------------------------------------------------------------------------------------

/** An empty half hour of the grid the person pressed: where a new meeting starts. */
export interface Slot {
  day: Day
  start: number
}

interface FormState {
  day: Day
  start: number
  end: number
}

const LAST = 24 * 60 - agenda.STEP

/** The form's first values: the meeting's own, or today at the next full hour for an hour. */
export function startForm(item: AgendaItem | null, now: number, zone?: string, slot?: Slot): FormState {
  if (item) {
    const [start, end] = [minutesOf(item.start, zone), minutesOf(item.end, zone)]
    // A meeting that ends on another day is cut at the end of its first.
    const sameDay = dayOf(item.start, zone) === dayOf(item.end, zone)
    return { day: dayOf(item.start, zone), start, end: sameDay && end > start ? end : LAST }
  }
  if (slot) return { day: slot.day, start: slot.start, end: Math.min(slot.start + 60, LAST) }
  const start = Math.min((Math.floor(minutesOf(now, zone) / 60) + 1) * 60, 23 * 60)
  return { day: dayOf(now, zone), start, end: Math.min(start + 60, LAST) }
}

interface EditProps {
  /** Null: a new meeting. */
  item: AgendaItem | null
  now: number
  /** Where a new meeting starts, when it was made from the grid. */
  slot?: Slot
  onClose: () => void
  /** Saved: the agenda reads again. */
  onSaved: (item: AgendaItem, showDetail: boolean) => void
  googleCalendar?: boolean
}

export function MeetingForm({ item, slot, now, onClose, onSaved, googleCalendar }: EditProps) {
  const [form, setForm] = useState(() => startForm(item, now, undefined, slot))
  const [title, setTitle] = useState(item?.title ?? "")
  const [originalGuests] = useState(() => [...new Map(
    (item?.people ?? []).map(({ email }) => [email.toLowerCase(), email] as const)
  ).values()])
  const [people, setPeople] = useState(originalGuests)
  const originalGuestKeys = new Set(originalGuests.map((email) => email.toLowerCase()))
  const guestsChanged = (guests: readonly string[]) =>
    guests.length !== originalGuestKeys.size || guests.some((email) => !originalGuestKeys.has(email.toLowerCase()))
  const [guestDraft, setGuestDraft] = useState("")
  const [guestError, setGuestError] = useState<string>()
  const [link, setLink] = useState(item?.link ?? "")
  const [location, setLocation] = useState(item?.location ?? "")
  const [description, setDescription] = useState<string>()
  const [editingDescription, setEditingDescription] = useState(!!item?.description)
  const [repeat, setRepeat] = useState(initialRecurrence)
  const [wholeDay, setWholeDay] = useState(false)
  const [lastDay, setLastDay] = useState<Day | null>(null)
  const [timeZone, setTimeZone] = useState(systemZone)
  const [showTimeZone, setShowTimeZone] = useState(false)
  const [video, setVideo] = useState<"none" | "meet" | "manual">(item?.link ? "manual" : "none")
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const editing = item !== null

  const timeOptions = (current: number) => agenda.timeOptions(current).map((minutes) => ({ id: String(minutes), label: hm(minutes) }))

  const guestsWithDraft = () => {
    const incoming = agenda.peopleOf(guestDraft)
    if (guestDraft.trim() && (incoming.length === 0 || incoming.some((email) => email.length > 320 || !/^[^@<>]+@[^@<>]+$/.test(email)))) {
      setGuestError(m("guestInvalid"))
      return null
    }
    const existing = new Set(people.map((email) => email.toLowerCase()))
    const all = [...people, ...incoming.filter((email) => !existing.has(email.toLowerCase()))]
    if (guestsChanged(all) && all.length > GUEST_LIMIT) {
      setGuestError(m("guestLimit", { count: GUEST_LIMIT }))
      return null
    }
    setGuestError(undefined)
    return all
  }

  const save = () => {
    if (busy) return
    const dates = wholeDay ? { start: form.day, end: addDays(lastDay ?? form.day, 1) } : undefined
    const [start, end] = dates
      ? [Date.parse(dates.start), Date.parse(dates.end)]
      : [agenda.at(form.day, form.start, timeZone), agenda.at(form.day, form.end, timeZone)]
    const name = title.trim()
    if (name === "") return setProblem(t("agenda.noTitle"))
    if (start === null || end === null || end <= start) return setProblem(t("agenda.badTime"))
    const series = recurrenceValue(repeat, form.day, timeZone, wholeDay)
    if (series === null) return setProblem(m("seriesInvalid"))
    const generateMeet = !editing && googleCalendar === true && video === "meet"
    const callLink = !googleCalendar || editing || video === "manual" ? link.trim() : ""
    const guests = guestsWithDraft()
    if (!guests) return
    const place = location.trim()
    const inviteDescription = description?.trim()
    if (inviteDescription !== undefined && inviteDescription.length > DESCRIPTION_LIMIT) return setProblem(m("descriptionTooLong"))
    const placeChanged = place !== (item?.location ?? "")
    const linkChanged = callLink !== (item?.link ?? "")
    const body = {
      title: name,
      start,
      end,
      ...(guestsChanged(guests) && { people: guests }),
      ...((linkChanged || (placeChanged && editing)) && { link: callLink }),
      ...((placeChanged || (googleCalendar && linkChanged)) && { location: place }),
      ...(inviteDescription !== undefined && inviteDescription !== (item?.description ?? "") && { description: inviteDescription }),
      ...(!editing && series && { repeat: series }),
      ...(!editing && dates && { dateRange: dates }),
      ...(!editing && googleCalendar && !dates && { timeZone }),
      ...(generateMeet && { generateMeet })
    }
    setBusy(true)
    setProblem(null)
    const done = editing ? engine.agenda.updateMeeting(item.id, body) : engine.agenda.createMeeting(body)
    done
      .then((saved) => {
        onClose()
        onSaved(saved, generateMeet)
      })
      .catch((error) => {
        console.error("meeting:", error)
        setBusy(false)
        setProblem(refusalMessage(error) ?? t("agenda.failed"))
      })
  }

  const scheduling = !editing && googleCalendar
  return (
    <Dialog title={t(editing ? "agenda.editTitle" : "agenda.newTitle")} isOpen onClose={onClose} header={(heading) => <MeetingHeader title={heading} onClose={onClose} />}>
      <DialogForm className="@container min-w-0" onSubmit={(event) => {
        event.preventDefault()
        save()
      }}>
        <MeetingRow>
          <Field label={t("agenda.fieldTitle")} hideLabel placeholder={m("formTitleHint")} value={title} onChange={setTitle} autoFocus />
        </MeetingRow>
        <div className="grid min-w-0 gap-2">
          <MeetingRow icon={wholeDay ? Calendar : Clock}>
            <div className="grid min-w-0 gap-2 @min-[27rem]:grid-cols-2">
              <DatePicker label={t("agenda.fieldDay")} hideLabel={!wholeDay} value={form.day} onChange={(day) => {
                setForm((f) => ({ ...f, day }))
                if (lastDay && lastDay < day) setLastDay(day)
              }} />
              {wholeDay ? (
                <DatePicker label={m("endDate")} value={lastDay ?? form.day} min={form.day} onChange={setLastDay} />
              ) : (
                <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 tabular-nums">
                  <Select label={t("agenda.fieldStart")} className={FULL_SELECT} options={timeOptions(form.start)} value={String(form.start)} onChange={(id) => {
                    setForm((f) => {
                      const length = Math.max(f.end - f.start, agenda.STEP)
                      const start = Number(id)
                      return { ...f, start, end: Math.min(start + length, LAST) }
                    })
                  }} />
                  <span aria-hidden className="text-fg-dim">–</span>
                  <Select label={t("agenda.fieldEnd")} className={FULL_SELECT} options={timeOptions(form.end)} value={String(form.end)} onChange={(id) => setForm((f) => ({ ...f, end: Number(id) }))} />
                </div>
              )}
            </div>
          </MeetingRow>
          {scheduling && (
            <MeetingRow icon={Repeat}>
              <MeetingRecurrence value={repeat} day={form.day} onChange={setRepeat}>
                <div className="flex min-w-0 grow flex-wrap items-center justify-between gap-1">
                  {!wholeDay && (
                    <Button variant="ghost" size="xs" className="px-1.5" aria-expanded={showTimeZone} onPress={() => setShowTimeZone((shown) => !shown)}>
                      <Globe size={16} aria-hidden />{m("timeZone")}
                    </Button>
                  )}
                  <Switch className="gap-2 text-small text-fg-secondary @min-[27rem]:ml-auto" isSelected={wholeDay} onChange={setWholeDay}>{m("allDay")}</Switch>
                </div>
              </MeetingRecurrence>
            </MeetingRow>
          )}
          {!wholeDay && (showTimeZone || timeZone !== systemZone()) && (
            <MeetingRow icon={Globe}>
              {showTimeZone
                ? <Select label={m("timeZone")} className={FULL_SELECT} options={timeZones()} value={timeZone} onChange={setTimeZone} />
                : <span className={cx(ROW_VALUE, "text-small text-fg-muted")}>{timeZone.replaceAll("_", " ")}</span>}
            </MeetingRow>
          )}
          {item?.recurring && <MeetingRow icon={Repeat}><span className={cx(ROW_VALUE, "text-small text-fg-muted")}>{m("editOccurrence")}</span></MeetingRow>}
        </div>
        <div className="grid min-w-0 gap-1 border-t border-border pt-3">
          <MeetingRow icon={People}>
            <MeetingGuests people={people} draft={guestDraft} error={guestError} busy={busy} onChange={(value) => {
              setGuestDraft(value)
              setGuestError(undefined)
            }} onAdd={() => {
              const guests = guestsWithDraft()
              if (guests) {
                setPeople(guests)
                setGuestDraft("")
              }
            }} onRemove={(email) => {
              setPeople((current) => current.filter((guest) => guest !== email))
              setGuestError(undefined)
            }} />
          </MeetingRow>
          <MeetingRow icon={Link}>
            {scheduling ? (
              <div className="grid min-w-0 gap-1">
                <Select label={m("meetingVideo")} value={video} variant="toolbar" className="min-w-0 self-center justify-self-start [&>button]:h-(--field-h) [&>button]:text-body [&_.zr-menu-label]:truncate" options={[
                  { id: "none", label: m("noVideoCall") }, { id: "meet", label: m("addMeet") }, { id: "manual", label: m("addManualLink") }
                ]} onChange={(option) => {
                  if (option === "none" || option === "meet" || option === "manual") setVideo(option)
                }} />
                {video === "manual" && <Field label={t("agenda.fieldLink")} hideLabel placeholder="https://" value={link} onChange={setLink} />}
              </div>
            ) : <Field label={t("agenda.fieldLink")} hideLabel placeholder={m("addManualLink")} value={link} onChange={setLink} inputClassName={INLINE_INPUT} />}
          </MeetingRow>
          <MeetingRow icon={Pin}>
            <Field label={m("location")} hideLabel placeholder={m("locationPlaceholder")} value={location} onChange={setLocation} maxLength={2000} inputClassName={INLINE_INPUT} />
          </MeetingRow>
          <MeetingRow icon={AlignLeft}>
            {editingDescription ? (
              <InviteDescription value={item?.description ?? ""} editable={!busy} autoFocus={!item?.description} onChange={(markdown, html) => setDescription(googleCalendar ? html : markdown)} />
            ) : (
              <Button variant="ghost" className="justify-self-start justify-start px-2 font-normal text-fg-muted" onPress={() => setEditingDescription(true)}>
                {m("descriptionPlaceholder")}
              </Button>
            )}
          </MeetingRow>
        </div>
        {problem && <Note tone="danger" className="py-0">{problem}</Note>}
        <MeetingFooter>
          <Button variant="ghost" onPress={onClose}>{t("common.cancel")}</Button>
          <Button type="submit" variant="primary" isDisabled={busy}>{t(editing ? "common.save" : "common.create")}</Button>
        </MeetingFooter>
      </DialogForm>
    </Dialog>
  )
}

// ---- no account ------------------------------------------------------------------------------------------------

/**
 * "Connect your calendar": the calendars that can be connected. Google's Connect starts Zorel's own Google sign-in in the
 * browser (spec 032); Outlook is not there yet.
 */
export function ConnectDialog({ onConnect, onClose }: { onConnect: () => void; onClose: () => void }) {
  return (
    <Dialog title={t("agenda.connectTitle")} isOpen onClose={onClose}>
      <p className="zr-dialog-body">{t("agenda.connectLede")}</p>
      <ul className="m-0 list-none rounded-block border border-border bg-surface p-0">
        <li className="flex items-center gap-3 p-3 not-first:border-t not-first:border-border">
          <Calendar size={16} aria-hidden />
          <span className="flex min-w-0 flex-1 flex-col">
            <strong className="font-medium">{t("agenda.google")}</strong>
            <span className="text-small text-fg-muted">{t("agenda.googleHint")}</span>
          </span>
          <Button variant="primary" size="sm" onPress={() => { onClose(); onConnect() }}>
            {t("agenda.connect")}
          </Button>
        </li>
        <li className="flex items-center gap-3 p-3 not-first:border-t not-first:border-border">
          <Calendar size={16} aria-hidden />
          <span className="flex min-w-0 flex-1 flex-col">
            <strong className="font-medium">{t("agenda.outlook")}</strong>
            <span className="text-small text-fg-muted">{t("agenda.outlookHint")}</span>
          </span>
          <span className="text-small text-fg-muted">{t("agenda.soon")}</span>
        </li>
      </ul>
      <p className="m-0 flex items-center gap-2 text-small text-fg-muted">
        <Lock size={16} aria-hidden />
        {t("agenda.onlyYours")}
      </p>
      <DialogActions>
        <Button variant="ghost" onPress={onClose}>
          {t("agenda.notNow")}
        </Button>
      </DialogActions>
    </Dialog>
  )
}
