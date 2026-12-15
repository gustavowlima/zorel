// Agenda's dialogs: a meeting's detail, New meeting / Edit (one form), and "Connect your calendar" for a person with no
// calendar account. A save the calendar refuses keeps its dialog open with the calendar's own words.
import { formatDuration, t } from "@zorel/i18n"
import { Button, DatePicker, Dialog, Field, PillSelect } from "@zorel/ui"
import { Calendar, Link, Lock } from "@zorel/icons"
import { useState } from "react"
import { engine } from "../../engine"
import { refusalMessage } from "./api"
import { openExternal } from "./external"
import { clock, hm, weekdayDate } from "./format"
import * as agenda from "./rules"
import { dayOf, minutesOf, type Day } from "./time"
import type { AgendaItem } from "./types"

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

// ---- detail ----------------------------------------------------------------------------------------------------

interface DetailProps {
  item: AgendaItem
  /** The calendar account's name and address. */
  account: { name: string; email: string | null } | null
  now: number
  onEdit: (item: AgendaItem) => void
  onClose: () => void
}

/** A meeting's detail: when, where the call is, who is in it and what they answered, Edit and Join the call. */
export function MeetingDetail({ item, account, now, onEdit, onClose }: DetailProps) {
  let when = `${weekdayDate(item.start)} · ${clock(item.start)}–${clock(item.end)}`
  const until = agenda.until(item, now)
  if (until.kind === "in") when = `${when} · ${t("agenda.starts", { time: formatDuration(Math.ceil(until.ms / 60_000) * 60_000) })}`
  const says = (item.people ?? []).map((who) => {
    const name = account?.email === who.email ? t("agenda.you") : (who.name ?? who.email)
    const answer = who.answer ? agenda.answerKey(who.answer) : null
    return answer ? `${name}: ${t(`agenda.answer.${answer}`)}` : name
  })
  const link = item.link
  return (
    <Dialog title={item.title} isOpen onClose={onClose} size="lg">
      <p className="m-0 -mt-2.5 text-body-xs text-fg-muted">{when}</p>
      {link && (
        <p className="m-0 flex items-center gap-3">
          <Link size={16} aria-hidden />
          <span>{link.replace(/^https?:\/\//, "")}</span>
        </p>
      )}
      {says.length > 0 && (
        <p className="m-0 flex items-center gap-3">
          <PeopleStack item={item} />
          <span>{says.join(", ")}</span>
        </p>
      )}
      <div className="flex items-center gap-3 border-t border-border pt-4">
        <span className="flex min-w-0 flex-1 items-center gap-1.5 text-small text-fg-muted">
          <Calendar size={16} aria-hidden />
          {t("agenda.source", { name: account?.name ?? "" })}
        </span>
        <Button size="sm" onPress={() => onEdit(item)}>
          {t("common.edit")}
        </Button>
        <Button variant="ghost" onPress={onClose}>
          {t("common.close")}
        </Button>
        {link && agenda.isOpenable(link) && (
          <Button variant="primary" onPress={() => void openExternal(agenda.linkUrl(link))}>
            {t("agenda.join")}
          </Button>
        )}
      </div>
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

/**
 * The body of POST /api/agenda/meetings (new) or PATCH (edit: people and link are sent even when empty, so a cleared field
 * clears).
 */
export function bodyOf(title: string, start: number, end: number, people: string, link: string, editing: boolean) {
  const who = agenda.peopleOf(people)
  return { title, start, end, ...(editing || who.length > 0 ? { people: who } : {}), ...(editing || link !== "" ? { link } : {}) }
}

interface EditProps {
  /** Null: a new meeting. */
  item: AgendaItem | null
  now: number
  /** Where a new meeting starts, when it was made from the grid. */
  slot?: Slot
  onClose: () => void
  /** Saved: the agenda reads again. */
  onSaved: () => void
}

export function MeetingForm({ item, slot, now, onClose, onSaved }: EditProps) {
  const [form, setForm] = useState(() => startForm(item, now, undefined, slot))
  const [title, setTitle] = useState(item?.title ?? "")
  const [people, setPeople] = useState((item?.people ?? []).map((w) => w.email).join(", "))
  const [link, setLink] = useState(item?.link ?? "")
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const editing = item !== null

  const timeOptions = (current: number) => agenda.timeOptions(current).map((minutes) => ({ id: String(minutes), label: hm(minutes) }))

  const save = () => {
    if (busy) return
    const [start, end] = [agenda.at(form.day, form.start), agenda.at(form.day, form.end)]
    const name = title.trim()
    if (name === "") return setProblem(t("agenda.noTitle"))
    if (start === null || end === null || end <= start) return setProblem(t("agenda.badTime"))
    const body = bodyOf(name, start, end, people.trim(), link.trim(), editing)
    setBusy(true)
    setProblem(null)
    const done = editing ? engine.agenda.updateMeeting(item.id, body) : engine.agenda.createMeeting(body)
    done
      .then(() => {
        onClose()
        onSaved()
      })
      .catch((error) => {
        console.error("meeting:", error)
        setBusy(false)
        setProblem(refusalMessage(error) ?? t("agenda.failed"))
      })
  }

  return (
    <Dialog title={t(editing ? "agenda.editTitle" : "agenda.newTitle")} isOpen onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          save()
        }}
      >
        <Field label={t("agenda.fieldTitle")} value={title} onChange={setTitle} autoFocus />
        <DatePicker label={t("agenda.fieldDay")} value={form.day} onChange={(day) => setForm((f) => ({ ...f, day }))} />
        <div className="grid grid-cols-2 gap-3">
          <div className="flex min-w-0 flex-col gap-1.5">
            <span className="zr-field-label">{t("agenda.fieldStart")}</span>
            <PillSelect
              label={t("agenda.fieldStart")}
              size="filled"
              options={timeOptions(form.start)}
              value={String(form.start)}
              onChange={(id) =>
                // The end keeps the meeting's length while the start moves.
                setForm((f) => {
                  const length = Math.max(f.end - f.start, agenda.STEP)
                  const start = Number(id)
                  return { ...f, start, end: Math.min(start + length, LAST) }
                })
              }
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <span className="zr-field-label">{t("agenda.fieldEnd")}</span>
            <PillSelect label={t("agenda.fieldEnd")} size="filled" options={timeOptions(form.end)} value={String(form.end)} onChange={(id) => setForm((f) => ({ ...f, end: Number(id) }))} />
          </div>
        </div>
        <Field label={t("agenda.fieldPeople")} description={t("agenda.peopleHint")} value={people} onChange={setPeople} />
        <Field label={t("agenda.fieldLink")} value={link} onChange={setLink} />
        {problem && (
          <p className="m-0 text-small text-danger" role="alert">
            {problem}
          </p>
        )}
        <div className="zr-dialog-actions">
          <Button variant="ghost" onPress={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" variant="primary" isDisabled={busy}>
            {t(editing ? "common.save" : "common.create")}
          </Button>
        </div>
      </form>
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
            <strong>{t("agenda.google")}</strong>
            <span className="text-small text-fg-muted">{t("agenda.googleHint")}</span>
          </span>
          <Button size="sm" onPress={() => (onClose(), onConnect())}>
            {t("agenda.connect")}
          </Button>
        </li>
        <li className="flex items-center gap-3 p-3 not-first:border-t not-first:border-border">
          <Calendar size={16} aria-hidden />
          <span className="flex min-w-0 flex-1 flex-col">
            <strong>{t("agenda.outlook")}</strong>
            <span className="text-small text-fg-muted">{t("agenda.outlookHint")}</span>
          </span>
          <span className="text-small text-fg-muted">{t("agenda.soon")}</span>
        </li>
      </ul>
      <p className="m-0 flex items-center gap-2 text-small text-fg-muted">
        <Lock size={16} aria-hidden />
        {t("agenda.onlyYours")}
      </p>
      <div className="zr-dialog-actions">
        <Button variant="ghost" onPress={onClose}>
          {t("agenda.notNow")}
        </Button>
      </div>
    </Dialog>
  )
}
