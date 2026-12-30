import { MEETING_TITLE_MAX, SEGMENT_PAGE, type Meeting, type MeetingDetail, type Segment } from "@zorel/client"
import { formatDuration, t } from "@zorel/i18n"
import { ArrowDown, Check, Copy, More, Pencil, Search, Warning } from "@zorel/icons"
import "./meeting-bot.css"
import { AvatarStack, Button, Card, Dialog, DialogBody, IconButton, InlineInput, DialogActions, DialogForm, Field, Menu, Note, Pill, Segmented, Spinner, Splitter, cx, groupTitleStyles } from "@zorel/ui"
import { read, write } from "../../platform/local-store"
import { createPortal } from "react-dom"
import { type ReactNode, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react"
import { engine } from "../../engine"
import { crumbButtonStyles, Crumbs } from "../../shell/crumbs"
import { useScreenSearch } from "../../shell/screen-search"
import { TopBar } from "../../shell/top-bar"
import { useResource } from "../../state/resource"
import { ActionToast } from "../toast"
import { clock, date } from "./format"
import { mm } from "./meeting-bot-messages"
import { useMeetingBotStart } from "./meeting-bot-start"
import { MeetingHeader } from "./meeting-dialogs"
import { stepIndex } from "../../artifacts/shared/find/match"
import { MeetingPoints } from "./meeting-points"
import { AgendaFind } from "./agenda-find"
import { FadeScroll } from "../../components/fade-scroll"
import { MeetingNotes } from "./meeting-notes"
import { speakersOf, timestamp, Transcript, transcriptText } from "./meeting-transcript"

const PANEL_KEY = "zorel.meetingPanelWidth"
const [PANEL_MIN, PANEL_DEFAULT, PANEL_MAX] = [320, 400, 640]
/** The notes keep at least this much beside the panel; under NARROW the three are tabs of one column. */
const [NOTES_MIN, NARROW] = [380, 720]
type View = "notes" | "transcript" | "actions"
const active = (state: Meeting["state"]) => state !== "ended" && state !== "interrupted" && state !== "failed"
const pending = (state: Meeting["state"]) => state === "idle" || state === "joining" || state === "waiting_room"
const normalize = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
const heading = (meeting: Meeting) => meeting.title.trim() || mm("untitled")
const durationOf = (meeting: Meeting) => meeting.startedAt != null && meeting.endedAt != null ? formatDuration(meeting.endedAt - meeting.startedAt) : undefined

export function MeetingBotDialog({ onClose, onSent, onSignInRequired }: { onClose: () => void; onSent: (meeting: Meeting) => void; onSignInRequired: () => void }) {
  const [url, setUrl] = useState("")
  const { busy, error, start } = useMeetingBotStart(onSent, onSignInRequired)

  return (
    <Dialog title={mm("title")} isOpen onClose={onClose} header={(title) => <MeetingHeader title={title} onClose={onClose} />}>
      <DialogForm onSubmit={(event) => { event.preventDefault(); void start(url) }}>
        <Field label={mm("link")} value={url} onChange={setUrl} placeholder="https://meet.google.com/abc-defg-hij" autoFocus isDisabled={busy} />
        {error && <Note tone="danger" className="py-0">{error}</Note>}
        <DialogActions>
          <Button type="submit" variant="primary" isDisabled={busy || !url.trim()}>{mm(busy ? "sending" : "send")}</Button>
        </DialogActions>
      </DialogForm>
    </Dialog>
  )
}

export function MeetingRequests({ selected, submitted, onSelect, newMeeting, onCalendar, onRetried, onSignInRequired }: {
  selected: string | null; submitted: Meeting | null; onSelect: (id: string | null) => void; newMeeting: ReactNode; onCalendar: () => void
  onRetried: (meeting: Meeting) => void; onSignInRequired: () => void
}) {
  const { state, reload } = useResource(() => engine.meetings.list(), [], "agenda.meeting-requests")
  const previous = useRef<readonly Meeting[] | null>(null)
  if (state.kind === "ready") previous.current = state.data
  const list = previous.current
  const offline = state.kind === "failed"

  useEffect(() => {
    if (state.kind === "loading" || (state.kind === "ready" && state.reloading)) return
    const timer = setTimeout(reload, 4000)
    return () => clearTimeout(timer)
  }, [state, reload])

  const meetings = submitted && !list?.some((meeting) => meeting.id === submitted.id) ? [submitted, ...(list ?? [])] : list ?? []
  const [search, setSearch] = useState("")
  const [deleting, setDeleting] = useState<Meeting | null>(null)
  const [actionsSlot, setActionsSlot] = useState<HTMLElement | null>(null)
  const filter = normalize(search.trim())
  const results = filter ? meetings.filter((item) => normalize(heading(item)).includes(filter)) : meetings
  const current = results.filter(({ state }) => active(state))
  const history = results.filter(({ state }) => !active(state))
  const selectedMeeting = meetings.find(({ id }) => id === selected)
  const back = selected ? { label: mm("backToRequests"), onPress: () => onSelect(null) } : { label: mm("backToCalendar"), onPress: onCalendar }
  const loading = list === null && !offline
  const finder = useScreenSearch({ label: mm("searchMeetings"), value: search, onChange: setSearch, enabled: !selected && (meetings.length > 0 || search !== "") })
  const title = selectedMeeting ? heading(selectedMeeting) : mm(selected ? "meetingDetails" : "requests")
  const parentTitle = selected ? mm("requests") : t("agenda.title")

  return (
    <>
    {/* A meeting is a work surface, edge to edge; the history is a page with its centred column. */}
    <div className={cx("@container flex h-full min-h-0 min-w-0 flex-col", selected ? "overflow-hidden" : "overflow-auto px-(--page-pad) pt-6 pb-4 phone:pt-2")}>
      <TopBar title={title} back={back} crumbs={
        <Crumbs>
          <Crumbs.Link onPress={back.onPress}>{parentTitle}</Crumbs.Link>
          <Crumbs.Current>{selectedMeeting ? <MeetingTitle key={selectedMeeting.id} meeting={selectedMeeting} onRenamed={reload} /> : title}</Crumbs.Current>
        </Crumbs>
      }>
        {/* RequestDetail puts the way out of a call still going here, before New meeting. */}
        <span ref={setActionsSlot} className="contents" />
        {finder.button}
        {newMeeting}
      </TopBar>
      <div className={selected ? "flex min-h-0 w-full min-w-0 flex-1 flex-col" : "mx-auto grid w-full max-w-[848px] min-w-0 grid-cols-1 content-start gap-12 pb-12 phone:gap-8"}>
        {offline && <div className={cx("flex flex-wrap items-center gap-2 text-small text-fg-muted", selected && "border-b border-border px-(--page-pad) py-2")}>
          <span role="status">{mm("refreshFailed")}</span>
          <Button size="sm" onPress={reload}>{t("common.retry")}</Button>
        </div>}
        {selected ? (
          <RequestDetail key={selected} id={selected} meeting={selectedMeeting} actionsSlot={actionsSlot} onChanged={reload} onRetried={onRetried} onSignInRequired={onSignInRequired} />
        ) : (
          <>
            {loading && <span className="sr-only" role="status">{t("common.loading")}</span>}
            {(loading || current.length > 0) && <MeetingGroup title={mm("inProgress")} loading={loading && current.length === 0}>
              <MeetingRows meetings={current} onSelect={onSelect} />
            </MeetingGroup>}
            {(loading || history.length > 0 || !current.length) && (
              <MeetingGroup title={mm("history")} loading={loading && history.length === 0}>
                {history.length > 0
                  ? <MeetingRows meetings={history} onSelect={onSelect} onDelete={setDeleting} />
                  : <Note className="px-5 text-small">{mm(filter ? "noMeetingsFound" : list ? "emptyHistory" : "noData")}</Note>}
              </MeetingGroup>
            )}
          </>
        )}
      </div>
    </div>
    {finder.bar}
    {deleting && <DeleteRecordDialog meeting={deleting} onClose={() => setDeleting(null)} onDone={() => (setDeleting(null), reload())} />}
    </>
  )
}

/** Deleting a finished meeting takes its transcript, notes and actions with it: asked first. */
function DeleteRecordDialog({ meeting, onClose, onDone }: { meeting: Meeting; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const remove = async () => {
    setBusy(true)
    setFailed(false)
    try {
      await engine.meetings.removeRecord(meeting.id)
      onDone()
    } catch (error) {
      console.error("delete meeting:", error)
      setFailed(true)
      setBusy(false)
    }
  }
  return (
    <Dialog title={mm("deleteRecord")} isOpen size="sm" onClose={() => { if (!busy) onClose() }}>
      <DialogBody>{mm("deleteRecordBody", { title: heading(meeting) })}</DialogBody>
      {failed && <Note tone="danger" className="py-0">{mm("deleteRecordFailed")}</Note>}
      <DialogActions>
        <Button onPress={onClose} isDisabled={busy}>{t("common.cancel")}</Button>
        <Button variant="danger" onPress={() => void remove()} isDisabled={busy}>{t("common.delete")}</Button>
      </DialogActions>
    </Dialog>
  )
}

function MeetingGroup({ title, loading, children }: { title: string; loading: boolean; children: ReactNode }) {
  const titleId = useId()
  return (
    <section aria-labelledby={titleId} className="@container grid min-w-0 grid-cols-1 gap-4 phone:gap-3">
      <h2 id={titleId} className={groupTitleStyles}>{title}</h2>
      <Card className="overflow-hidden p-0" aria-busy={loading}>
        {loading ? <div className="px-5 py-3"><RequestPlaceholder /></div> : children}
      </Card>
    </section>
  )
}

function MeetingRows({ meetings, onSelect, onDelete }: { meetings: readonly Meeting[]; onSelect: (id: string) => void; onDelete?: (meeting: Meeting) => void }) {
  return (
    <ul className="m-0 list-none divide-y divide-border p-0">
      {meetings.map((meeting) => {
        return (
          <MeetingRow key={meeting.id} title={heading(meeting)} duration={durationOf(meeting)}
            time={<time dateTime={new Date(meeting.createdAt).toISOString()}>{date(meeting.createdAt)} · {clock(meeting.createdAt)}</time>}
            status={<MeetingStatusLabel meeting={meeting} />}
            onOpen={() => onSelect(meeting.id)} onDelete={onDelete && (() => onDelete(meeting))} />
        )
      })}
    </ul>
  )
}

function MeetingRow({ title, time, duration, status, onOpen, onDelete }: {
  title: string; time: ReactNode; duration?: string | undefined; status: ReactNode; onOpen: () => void; onDelete?: (() => void) | undefined
}) {
  const id = useId()
  return (
    <li className="group relative">
      <button type="button" aria-labelledby={`${id}-title`} aria-describedby={`${id}-time ${id}-status`}
        className={cx("grid min-h-(--row-h) w-full cursor-default grid-cols-[auto_minmax(0,1fr)] content-center items-center gap-x-3 gap-y-1 border-0 bg-transparent py-3 pl-5 text-left text-inherit [font:inherit] hover:bg-hover focus-visible:bg-hover active:bg-select phone:pl-4 @min-[44rem]:grid-cols-[minmax(0,1fr)_13rem_6rem_minmax(9rem,25%)] @min-[44rem]:gap-x-4", onDelete ? "pr-14" : "pr-5")}
        onClick={onOpen}>
        <span id={`${id}-title`} className="col-span-full truncate text-body font-medium @min-[44rem]:col-span-1" title={title}>{title}</span>
        <span id={`${id}-time`} className="text-small text-fg-muted tabular-nums">{time}</span>
        <span className="hidden text-small text-fg-muted tabular-nums @min-[44rem]:block">{duration}</span>
        <span id={`${id}-status`} className="text-small">{status}</span>
      </button>
      {onDelete && (
        <span className="absolute top-1/2 right-3 -translate-y-1/2">
          <Menu trigger={<IconButton icon={More} label={t("nav.moreFor", { name: title })} />} items={[{ type: "item", id: "delete", label: mm("deleteRecord"), danger: true }]} onAction={onDelete} />
        </span>
      )}
    </li>
  )
}

function RequestPlaceholder() {
  return (
    <div aria-hidden className="flex min-h-14 animate-appear items-center justify-between gap-4 opacity-0">
      <div className="grid min-w-0 flex-1 gap-2.5">
        <span className="h-3.5 w-36 max-w-full rounded-full bg-control" />
        <span className="h-2.5 w-24 max-w-full rounded-full bg-control" />
      </div>
      <span className="h-(--control-h-sm) w-20 shrink-0 rounded-item bg-control" />
    </div>
  )
}

// The bars move while the bot is in the call and listening (still when the user asks for less motion).
function ListeningBars() {
  return (
    <span aria-hidden className="inline-flex h-4 shrink-0 items-center gap-[3px]">
      {[0, 0.2, 0.4, 0.1].map((delay) => (
        <span key={delay} style={{ animationDelay: `${delay}s` }} className="h-3.5 w-[3px] origin-center scale-y-75 rounded-full bg-current animate-[meeting-wave_1s_ease-in-out_infinite] motion-reduce:animate-none" />
      ))}
    </span>
  )
}

const statusText = (meeting: Meeting) => {
  const cancelled = meeting.state === "ended" && meeting.ending === "asked" && meeting.startedAt === null
  return mm(meeting.failure === "refused" ? "refused" : cancelled ? "cancelled" : meeting.state)
}

/** A state with nothing to explain, as a badge beside the title. */
function MeetingStatusBadge({ meeting }: { meeting: Meeting }) {
  return (
    <Pill className="gap-2" tone={meeting.state === "in_call" ? "success" : meeting.state === "paused" ? "warning" : "neutral"}>
      {meeting.state === "in_call" && <ListeningBars />}
      {statusText(meeting)}
    </Pill>
  )
}

/** A call being transcribed: the state and its way out in one pill (the listening bars, the word, and a round stop). */
function LivePill({ meeting, onStop, isDisabled }: { meeting: Meeting; onStop: () => void; isDisabled: boolean }) {
  return (
    <div className="inline-flex items-center gap-2 rounded-full bg-success-soft py-1 pr-1 pl-3 text-small leading-small font-medium text-success">
      <span role="status" aria-atomic="true" className="inline-flex items-center gap-2"><ListeningBars />{statusText(meeting)}</span>
      <Button variant="ghost" onPress={onStop} isDisabled={isDisabled} aria-label={mm("leave")} className="size-7 shrink-0 rounded-full bg-control p-0 text-fg hover:bg-control-hover">
        <span aria-hidden className="size-2.5 rounded-[3px] bg-current" />
      </Button>
    </div>
  )
}

function MeetingStatusLabel({ meeting }: { meeting: Meeting }) {
  const label = statusText(meeting)
  const progressing = pending(meeting.state) || meeting.state === "leaving"
  return (
    <span className={cx("inline-flex min-w-0 items-center gap-2 font-medium", meeting.failure ? "text-danger" : "text-fg")}>
      {progressing && !meeting.failure && <span aria-hidden className="inline-flex shrink-0"><Spinner label={label} /></span>}
      {meeting.state === "in_call" && !meeting.failure && <ListeningBars />}
      {meeting.failure && <Warning size={16} aria-hidden className="shrink-0" />}
      <span>{label}</span>
    </span>
  )
}

function RequestStatus({ meeting, action }: { meeting: Meeting; action?: ReactNode }) {
  const failure = meeting.failure
  const explanation = failure === "refused" ? mm("refusedHint") : failure ? mm(failure) : (
    meeting.state === "waiting_room" ? mm("waitingHint") : meeting.state === "joining" ? mm("pendingHint") : undefined
  )
  const emphasized = failure || pending(meeting.state) || meeting.state === "leaving"
  return (
    <div className={cx(
      "flex min-w-0 flex-wrap items-center justify-between gap-3 text-small leading-small",
      emphasized && "rounded-item border px-3 py-2.5",
      emphasized && (failure ? "border-danger/20 bg-danger-soft" : "border-border bg-surface")
    )}>
      <div role="status" aria-atomic="true" className="grid min-w-0 gap-1">
        <MeetingStatusLabel meeting={meeting} />
        {explanation && <p className="m-0 ps-6 text-fg-secondary">{explanation}</p>}
      </div>
      {action}
    </div>
  )
}

/** The transcript's scroll column. While the call is `live` it follows the end as long as the reader is there, and offers a jump back
 *  when they have scrolled up; a finished one opens at its start. */
function FollowList({ follow, live, children }: { follow: number; live: boolean; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const atEnd = useRef(true)
  const [away, setAway] = useState(false)
  const toEnd = (smooth: boolean) => {
    const el = box.current
    if (!el) return
    if (smooth && el.scrollTo) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" })
    else el.scrollTop = el.scrollHeight
  }
  useLayoutEffect(() => {
    if (live && atEnd.current) toEnd(false)
  }, [follow])
  return (
    <div className="relative min-h-0 flex-1">
      <FadeScroll box={box} className="h-full px-4 pt-4 pb-7"
        onScroll={() => {
          const el = box.current
          if (!el) return
          atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48
          setAway(!atEnd.current)
        }}>
        {children}
      </FadeScroll>
      {live && away && <IconButton icon={ArrowDown} label={mm("scrollEnd")} className="absolute right-5 bottom-2 bg-float shadow-float" onPress={() => toEnd(true)} />}
    </div>
  )
}

/** How many names the line under the title spells out before counting the rest. */
const NAMES_SHOWN = 3

/** The meeting's title, renamed in place: click it, Enter keeps, Escape drops. */
function MeetingTitle({ meeting, onRenamed }: { meeting: Meeting; onRenamed: () => void }) {
  const [editing, setEditing] = useState(false)
  const settled = useRef(false) // Enter commits, and then the field blurs as it goes: only the first counts
  const [renamed, setRenamed] = useState<string | null>(null) // shown at once, before the list brings it back
  const [failed, setFailed] = useState(false)
  const title = renamed ?? heading(meeting)
  const edit = () => {
    settled.current = false
    setEditing(true)
  }
  const stop = () => {
    settled.current = true
    setEditing(false)
  }
  const commit = async (text: string) => {
    if (settled.current) return
    stop()
    const name = text.trim()
    if (!name || name === title) return
    setRenamed(name)
    setFailed(false)
    try {
      await engine.meetings.rename(meeting.id, name)
      onRenamed()
    } catch (error) {
      console.error("rename meeting:", error)
      setRenamed(null)
      setFailed(true)
    }
  }
  return (
    <>
      {editing
        ? <InlineInput label={mm("renameLabel")} value={title} maxLength={MEETING_TITLE_MAX} onCommit={(text) => void commit(text)} onCancel={stop}
            className="m-0 block h-(--control-h-sm) w-[min(24rem,60vw)] max-w-full border-0 bg-transparent px-1.5 py-0 text-fg shadow-[0_1px_0_var(--color-accent-text)] outline-none [font:inherit]" />
        : <button type="button" title={mm("rename")} onClick={edit} className={cx(crumbButtonStyles, "group -ml-1.5 max-w-full gap-2 text-fg hover:bg-hover")}>
            <span className="truncate">{title}</span>
            <Pencil size={14} aria-hidden className="flex-none text-fg-dim opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 pointer-coarse:opacity-100" />
          </button>}
      {failed && createPortal(<ActionToast feedback={{ message: mm("renameFailed"), tone: "error" }} onClose={() => setFailed(false)} />, document.body)}
    </>
  )
}

function RequestDetail({ id, meeting, actionsSlot, onChanged, onRetried, onSignInRequired }: {
  id: string; meeting: Meeting | undefined; actionsSlot: HTMLElement | null; onChanged: () => void
  onRetried: (meeting: Meeting) => void; onSignInRequired: () => void
}) {
  const resend = useMeetingBotStart(onRetried, onSignInRequired)
  const [detail, setDetail] = useState<MeetingDetail | null>(null)
  const [query, setQuery] = useState("")
  const [loadError, setLoadError] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [revision, retry] = useState(0)

  useEffect(() => {
    let open = true
    let timer: ReturnType<typeof setTimeout>
    let segments: Segment[] = []
    const refresh = async () => {
      try {
        const next = await engine.meetings.detail(id, (segments.at(-1)?.seq ?? -1) + 1)
        if (!open) return
        segments = [...segments, ...next.segments]
        setDetail({ ...next, segments })
        setLoadError(false)
        if (next.segments.length === SEGMENT_PAGE) timer = setTimeout(refresh, 0)
        else if (active(next.meeting.state) || next.notesStatus === "generating") timer = setTimeout(refresh, 2000)
      } catch {
        if (!open) return
        setLoadError(true)
        timer = setTimeout(refresh, 4000)
      }
    }
    void refresh()
    return () => {
      open = false
      clearTimeout(timer)
    }
  }, [id, revision])

  const leave = async () => {
    setBusy(true)
    setError(null)
    try {
      await engine.meetings.leave(id)
      setStopping(true)
      retry((n) => n + 1)
      onChanged()
    } catch {
      setError(mm("failedLeave"))
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [copied])

  const copy = async (segments: readonly Segment[]) => {
    try {
      await navigator.clipboard.writeText(transcriptText(segments))
      setError(null)
      setCopied(true)
    } catch {
      setError(mm("copyFailed"))
    }
  }

  const latest = meeting && !active(meeting.state) ? meeting : detail?.meeting ?? meeting
  const transcript = detail && latest && (
    detail.segments.length > 0 ||
    latest.state === "in_call" || latest.state === "paused" || latest.startedAt != null
  ) ? detail : null
  const terms = normalize(query.trim()).split(/\s+/).filter(Boolean)
  const segments = transcript?.segments ?? []
  const visibleSegments = terms.length ? segments.filter((segment) => {
    const searchable = normalize(`${timestamp(segment.startMs)} ${segment.gap ? mm("gap") : `${segment.speaker || mm("unknownSpeaker")} ${segment.text}`}`)
    return terms.every((term) => searchable.includes(term))
  }) : segments
  const [searching, setSearching] = useState(false)
  const openPoints = detail?.items.filter((item) => item.status === "open" && (item.kind === "action" || item.kind === "question")).length ?? 0
  const [view, setView] = useState<View>(() => new URLSearchParams(window.location.search).get("tab") === "actions" ? "actions" : "notes")
  const [at, setAt] = useState(0)
  const [cited, setCited] = useState<{ seq: number }>()
  const found = terms.length ? visibleSegments[Math.min(at, visibleSegments.length - 1)]?.seq : undefined
  const match = useMemo(() => found === undefined ? undefined : { seq: found }, [found])
  const speakers = speakersOf(segments)
  // A citation in the notes shows what was said: a search would hide it, so the search closes.
  const cite = (seq: number) => {
    setView("transcript")
    setSearching(false)
    setQuery("")
    setCited({ seq })
  }
  const [panelWidth, setPanelWidth] = useState(() => Number(read(PANEL_KEY)) || PANEL_DEFAULT)
  const [room, setRoom] = useState(window.innerWidth)
  const watch = useCallback((node: HTMLElement | null) => {
    if (!node || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(() => setRoom((was) => node.clientWidth || was))
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  const showTranscript = transcript || (latest && pending(latest.state))
  const shown = latest && (stopping && active(latest.state) ? { ...latest, state: "leaving" as const } : latest)
  const live = !!shown && shown.state === "in_call" && !shown.failure && !stopping
  const quiet = !!shown && !shown.failure && !pending(shown.state) && shown.state !== "leaving" && shown.state !== "failed" && shown.state !== "interrupted"
  const showActions = !!detail && (segments.length > 0 || detail.items.length > 0)
  const narrow = room < NARROW
  // Beside the notes the panel is the transcript until the actions are asked for; on a narrow screen each is a tab of its own.
  const side = showActions && (view === "actions" || !showTranscript) ? "actions" : "transcript"
  const tab = narrow ? (view === "notes" ? "notes" : side) : side
  const panel = !!detail && (!!showTranscript || showActions)
  const maxWidth = Math.max(PANEL_MIN, Math.min(PANEL_MAX, room - NOTES_MIN))
  const width = Math.min(Math.max(panelWidth, PANEL_MIN), maxWidth)
  const tabs = (
    // biome-ignore lint/a11y/useValidAriaRole: "role" is the Segmented component prop that picks the tabs layout, not a DOM ARIA role
    <Segmented role="tabs" label={mm("meetingDetails")} value={tab} onChange={(id) => setView(id as View)} options={[
      ...(narrow ? [{ id: "notes", label: mm("notesTab") }] : []),
      ...(showTranscript ? [{ id: "transcript", label: mm("transcript") }] : []),
      ...(showActions ? [{ id: "actions", label: mm("actionsTab"), ...(openPoints > 0 && { count: openPoints }) }] : [])
    ]} />
  )
  const tools = tab === "transcript" && segments.length > 0 && (
    <div className="-mr-1.5 flex flex-none items-center gap-1">
      <IconButton icon={Search} label={mm("searchTranscript")} aria-pressed={searching} onPress={() => (setSearching(!searching), setQuery(""), setAt(0), setCited(undefined))} />
      <IconButton icon={copied ? Check : Copy} label={mm(copied ? "copied" : "copy")} onPress={() => void copy(segments)} />
    </div>
  )
  // Who was there, when and for how long: the head of the notes. An ended meeting needs no badge to say so.
  const about = latest && shown && (
    <div className="flex min-w-0 items-center gap-2.5">
      {speakers.length > 0 && <AvatarStack people={speakers.map((name) => ({ kind: "person", name }))} max={NAMES_SHOWN} size={24} label={speakers.join(", ")} className="flex-none [&_.zr-stack-item]:ring-bg" />}
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-small text-fg-muted tabular-nums [&>*+*]:before:mr-2 [&>*+*]:before:content-['·']">
        {speakers.length > 0 && <span className="text-fg" title={speakers.join(", ")}>
          {speakers.slice(0, NAMES_SHOWN).join(", ")}{speakers.length > NAMES_SHOWN && ` +${speakers.length - NAMES_SHOWN}`}
        </span>}
        <time dateTime={new Date(latest.createdAt).toISOString()}>{date(latest.createdAt)}, {clock(latest.createdAt)}</time>
        {durationOf(latest) && <span>{durationOf(latest)}</span>}
      </div>
      {quiet && !live && (shown.state !== "ended" || statusText(shown) !== mm("ended")) && <div role="status" aria-atomic="true" className="flex-none"><MeetingStatusBadge meeting={shown} /></div>}
    </div>
  )
  const notice = (shown && !quiet) || error || loadError
  return (
    <section ref={watch} className="flex min-h-0 min-w-0 flex-1 flex-col">
      {actionsSlot && latest && createPortal(
        live && shown
          ? <LivePill meeting={shown} onStop={() => void leave()} isDisabled={busy} />
          : latest.state === "paused" && !stopping && <Button onPress={() => void leave()} isDisabled={busy}>{mm("leave")}</Button>,
        actionsSlot
      )}
      {resend.error && <ActionToast feedback={{ message: resend.error, tone: "error" }} onClose={resend.clearError} />}
      {notice && (
        <div className="grid flex-none gap-3 border-b border-border px-(--page-pad) py-3">
          {shown && !quiet && <RequestStatus meeting={shown}
            action={latest.state === "failed" || latest.state === "interrupted"
              ? <Button size="sm" isDisabled={resend.busy} onPress={() => void resend.retry(id)}>{resend.busy ? mm("sending") : t("common.retry")}</Button>
              : active(latest.state) && latest.state !== "leaving" && !stopping && <Button size="sm" onPress={() => void leave()} isDisabled={busy}>{mm(pending(latest.state) ? "cancelRequest" : "leave")}</Button>} />}
          {error && <p className="m-0 text-small text-danger" role="alert">{error}</p>}
          {loadError && <div className="flex flex-wrap items-center gap-2 text-small text-fg-muted">
            <span role="status">{mm("detailRefreshFailed")}</span>
            <Button size="sm" onPress={() => retry((n) => n + 1)}>{t("common.retry")}</Button>
          </div>}
        </div>
      )}
      {!detail && (showTranscript
        ? <p className="m-0 px-(--page-pad) py-4 text-small text-fg-muted">{mm("waitingTranscript")}</p>
        : !loadError && <div role="status" aria-label={t("common.loading")} className="px-(--page-pad) py-4"><RequestPlaceholder /></div>)}
      {detail && panel && narrow && <div className="flex h-(--topbar-h) flex-none items-center justify-between gap-2 border-b border-border px-(--page-pad)">{tabs}{tools}</div>}
      {/* What is not shown stays mounted: the notes may hold an edit about to be saved, the transcript its place. */}
      {detail && (
        <div className="flex min-h-0 flex-1">
          <div className={cx("min-h-0 min-w-0 flex-1", narrow && panel && tab !== "notes" ? "hidden" : "flex flex-col")}>
            <MeetingNotes detail={detail} about={about} onCite={cite} onSaved={(notesMarkdown) =>
              setDetail((current) => current && { ...current, notesMarkdown })
            } onGenerated={(next) => setDetail((current) => current && { ...current, ...next, segments: current.segments })} />
          </div>
          {panel && (
            <section aria-label={mm(side === "actions" ? "actionsTab" : "transcript")} style={narrow ? undefined : { width }}
              className={cx("relative min-h-0 min-w-0 flex-col", narrow ? "flex-1" : "flex-none border-l border-border bg-surface", narrow && tab === "notes" ? "hidden" : "flex")}>
              {!narrow && <Splitter label={mm("resizePanel")} edge="left" value={width} min={PANEL_MIN} max={maxWidth} onChange={setPanelWidth} onCommit={(value) => write(PANEL_KEY, String(value))} />}
              {!narrow && <div className="flex h-(--topbar-h) flex-none items-center justify-between gap-2 border-b border-border px-4">{tabs}{tools}</div>}
              {showTranscript && (
                <div className={cx("min-h-0 flex-1 flex-col", side === "transcript" ? "flex" : "hidden")}>
                  {segments.length > 0 && searching && (
                    <AgendaFind label={mm("searchTranscript")} query={query} onQuery={(value) => (setQuery(value), setAt(0))} total={visibleSegments.length} at={at}
                      onStep={(by) => setAt((index) => stepIndex(index, visibleSegments.length, by))} onClose={() => (setSearching(false), setQuery(""))} />
                  )}
                  <FollowList follow={visibleSegments.length} live={!!latest && active(latest.state)}>
                    {visibleSegments.length > 0
                      ? <Transcript segments={visibleSegments} speakers={speakers} target={match ?? cited} />
                      : <p className="m-0 text-small text-fg-muted">{mm(!transcript ? "waitingTranscript" : terms.length ? "noTranscriptMatches" : "emptyTranscript")}</p>}
                  </FollowList>
                </div>
              )}
              {showActions && side === "actions" && <MeetingPoints detail={detail} onDetail={(next) => setDetail((current) => current && { ...current, ...next, segments: current.segments })} />}
            </section>
          )}
        </div>
      )}
    </section>
  )
}
