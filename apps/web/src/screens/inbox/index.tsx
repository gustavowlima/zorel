// Notifications (GPUI screens/inbox.rs): on top what waits on the person ("Waiting on you": approval and question
// cards, the Check cards and the tasks in Your turn, the longest wait first: it leads, with the view's one blue button); below, the last week by day (tasks closed, requests that expired,
// what stopped and went on), today's with an unread dot and "Mark all as read" (this session only). All / Unread filter the history. Deciding here is the same
// as deciding in the chat.
// Like the GPUI inbox, a long list builds only the rows in view (the waiting cards and the history; short ones render plainly).
import { formatAge, formatTime, t } from "@zorel/i18n"
import { AgentFace, Button, EmptyState, Note, Page, Segmented, Skeleton, cx } from "@zorel/ui"
import { ShieldAlert } from "@zorel/icons"
import { Fragment, useEffect, useRef, useState, type ReactNode, type RefObject } from "react"
import { useNavigate, useSearchParams } from "react-router"
import { engine } from "../../engine"
import { Failed } from "../../components/loaded"
import { VirtualRows } from "../../components/virtual-rows"
import { useResource } from "../../state/resource"
import { agentName } from "../../shell/labels"
import { paths } from "../../shell/navigation"
import { workChat } from "../../shell/rules"
import { useShell } from "../../shell/store"
import type { Approval, Task, UncertainStep } from "../../shell/types"
import type { MeetingPending } from "@zorel/client"
import { mm } from "../agenda/meeting-bot-messages"
import { ApprovalCard } from "./approval-card"
import { groupByDay } from "../settings/audit-rules"
import { history, type Past, startOfDay } from "./history"
import { NotifyInvite } from "./notify-invite"
import { TopBar } from "../../shell/top-bar"
import { ApCard } from "./approval-parts"
import { ROW_LIST } from "../row-list"

type Filter = "all" | "pending" | "unread"

/** Rows split by a hairline inside the card's padding; on a phone they sit on the page. */
const RULE = "relative before:absolute before:top-0 before:right-5 before:left-5 before:z-1 before:h-px before:bg-border first:before:hidden data-[index='0']:before:hidden phone:before:inset-x-0"
/** The request that leads: a lighter ground and an amber edge. */
const LEAD = "relative bg-raised before:absolute before:top-4.5 before:bottom-4.5 before:left-0 before:w-0.5 before:rounded-r-full before:bg-warning phone:rounded-card phone:px-3"

/** A card's height before it is measured. */
const CARD_PX = 120
const PAST_PX = 68

export default function Inbox() {
  const shell = useShell()
  const navigate = useNavigate()
  const [filter, setFilter] = useState<Filter>("all")
  const [readBefore, setReadBefore] = useState(0)
  const [problem, setProblem] = useState<string>()
  // `?approval=<id>` (a row on Home): that card takes the focus and stands out; gone by now, a note says so.
  const target = useSearchParams()[0].get("approval")
  const focused = useRef<string>(undefined)
  const decided = useRef(new Set<string>())
  const closed = useResource(() => engine.approvals.closedTasks(), ["tasks"], "inbox.closedTasks")
  const meetingItems = useResource(() => engine.meetings.pendingItems(), ["tasks", "agenda"], "inbox.meetingItems")
  const expired = useResource(() => engine.approvals.expired(), [], "inbox.expired")
  const diary = useResource(() => engine.approvals.diary(), ["tasks"], "inbox.diary")
  const routines = useResource(() => engine.workspaces.routines(), ["routines"], "workspaces.routines")

  // Approvals come and go with chat statuses: the shell reads them again, and so do the requests that expired.
  const first = useRef(true)
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    expired.reload()
  }, [shell.approvals])

  const decide = (id: string, outcome: "approved" | "always" | "denied", reason?: string) => {
    setProblem(undefined)
    decided.current.add(id)
    engine.approvals.decide(id, outcome, reason, shell.needsYou.find((a) => a.id === id)?.actionHash).then(shell.reloadApprovals, (e: Error) => setProblem(engine.chats.isAdminsOnly(e) ? t("agent.perm.adminsOnly") : e.message))
  }
  const openChat = (chatId: string) => navigate(paths.chat(chatId))

  const past = history(
    closed.state.kind === "ready" ? closed.state.data : [],
    expired.state.kind === "ready" ? expired.state.data : [],
    diary.state.kind === "ready" ? diary.state.data : [],
    shell.agents,
    shell.chats,
    Date.now()
  )
    .map((p) => ({ past: p, at: p.at, unread: p.at > Math.max(readBefore, startOfDay(Date.now())) }))
    .filter((p) => filter === "all" || (filter === "unread" && p.unread))
  const meetings = meetingItems.state.kind === "ready" ? meetingItems.state.data : []
  // The longest wait first; a meeting's points carry no time of waiting and come last.
  const cards = [...[...shell.reviews].sort((a, b) => a.at - b.at), ...meetings.map((meeting) => ({ kind: "meeting" as const, key: `meeting-${meeting.meetingId}`, meeting }))]
  const targetIndex = target === null ? -1 : cards.findIndex((c) => c.kind === "card" && c.key === target)
  // The one blue button goes to the request asked for, else to the one that waits longest.
  const lead = targetIndex >= 0 ? target : cards[0]?.key
  // What was decided here is not news.
  const gone = shell.loaded && target !== null && targetIndex < 0 && !decided.current.has(target)

  const empty = cards.length === 0 && past.length === 0
  return (
    <Page className="min-h-full" aria-label={t("notifications.title")}>
      <TopBar title={t("notifications.title")}>
        <Segmented
          label={t("notifications.title")}
          value={filter}
          onChange={(id) => setFilter(id as Filter)}
          options={[
            { id: "all", label: t("notifications.tabs.all") },
            { id: "pending", label: t("notifications.tabs.pending") },
            { id: "unread", label: t("notifications.tabs.unread") }
          ]}
        />
      </TopBar>
      <NotifyInvite />
      {shell.failed && <Failed onRetry={shell.reload} detail={shell.failed} />}
      {problem && <Note tone="danger">{problem}</Note>}
      {gone && <Gone key={target} />}
      {!shell.loaded && !shell.failed && <Skeleton rows={4} label={t("common.loading")} />}
      {shell.retryReviews && <Note tone="danger">{t("home.suggestions.pendingError")} <Button size="sm" onPress={shell.retryReviews}>{t("common.retry")}</Button></Note>}
      {shell.loaded && !shell.retryReviews && !shell.reviewsLoading && empty && (
        <EmptyState className="my-auto" scene="inbox" title={t("inbox.empty")} hint={t("inbox.emptyDesc")} />
      )}
      {cards.length > 0 && (
        <Group title={t("notifications.waiting")} count={cards.length} note={t("notifications.waitingNote")}>
          <VirtualRows
            items={cards}
            className={ROW_LIST}
            rowClassName={RULE}
            getKey={(c) => c.key}
            estimate={CARD_PX}
            reveal={shell.loaded && targetIndex >= 0 ? targetIndex : undefined}
            render={(c) => {
              const first = c.key === lead
              const row =
                c.kind === "meeting" ? (
                  <MeetingCard meeting={c.meeting} lead={first} onOpen={() => navigate(`/agenda?requests=${encodeURIComponent(c.meeting.meetingId)}&tab=actions`)} />
                ) : c.kind === "yours" ? (
                  <YoursCard task={c.task} lead={first} onReview={() => openChat(workChat(c.task))} onDone={() => engine.approvals.closeTask(c.task.id).then(() => {}, (e: Error) => setProblem(e.message))} />
                ) : c.kind === "card" ? (
                  <Target approval={c.approval} selected={c.key === target} done={focused}>
                    <ApprovalCard approval={c.approval} onDecide={decide} onOpenChat={openChat} focus={first} list />
                  </Target>
                ) : (
                  <CheckCard step={c.step} lead={first} routine={routines.state.kind === "ready" ? routines.state.data.find((r) => r.id === c.step.routineId)?.name : undefined} onOpen={() => navigate(`/routines/${c.step.routineId}/runs/${c.step.runId}`)} />
                )
              return first ? <div className={LEAD}>{row}</div> : row
            }}
          />
        </Group>
      )}
      {groupByDay(past, Date.now()).map(({ day, entries }) => (
        <Group key={day} title={day} action={entries.some((p) => p.unread) && <Button variant="ghost" size="sm" className="-mr-3 text-small font-normal text-fg-muted touch:h-11" onPress={() => setReadBefore(Date.now())}>{t("notifications.markAllRead")}</Button>}>
          <VirtualRows list className={ROW_LIST} rowClassName={RULE} items={entries} getKey={({ past: p }) => p.key} estimate={PAST_PX} render={({ past: p, unread }) => <PastRow past={p} unread={unread} onOpen={() => openChat(p.chatId)} />} />
        </Group>
      ))}
      {shell.loaded && !shell.retryReviews && !shell.reviewsLoading && !empty && <p className="m-0 text-center text-small text-fg-muted">{t("inbox.thatsAll")}</p>}
    </Page>
  )
}

/** The card asked for by the address: focused and scrolled to once (a list that mounts it again doesn't take the focus back). */
function Target({ approval, selected, done, children }: { approval: Approval; selected: boolean; done: RefObject<string | undefined>; children: ReactNode }) {
  const box = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!selected || done.current === approval.id) return
    done.current = approval.id
    box.current?.scrollIntoView?.({ block: "center" })
    box.current?.focus({ preventScroll: true })
  }, [selected, approval.id, done])
  if (!selected) return children
  return (
    <section ref={box} tabIndex={-1} aria-current="true" aria-label={approval.summary} className="block bg-accent-faint">
      {children}
    </section>
  )
}

/** The request asked for is not waiting any more. It takes the focus only when nothing else has it. */
function Gone() {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (document.activeElement === document.body) box.current?.focus()
  }, [])
  return (
    <div ref={box} tabIndex={-1} role="status">
      <Note>{t("chat.approvalGone")}</Note>
    </div>
  )
}

function Group({ title, count, note, action, children }: { title: string; count?: number; note?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4" aria-label={title}>
      <div className="flex min-h-6 items-center gap-2">
        <h2 className="m-0 flex-none text-title leading-title font-semibold tracking-[-0.02em] text-fg">{title}</h2>
        {count !== undefined && <span className="text-small text-fg-muted tabular-nums">{count}</span>}
        {note && <span className="truncate text-small text-fg-muted phone:hidden">· {note}</span>}
        <span className="flex-1" />
        {action}
      </div>
      {children}
    </section>
  )
}

const ACTION = "phone:h-11"

function CheckCard({ step, routine, lead, onOpen }: { step: UncertainStep; routine?: string; lead: boolean; onOpen: () => void }) {
  return (
    <ApCard look="row">
      <ApCard.Head>
        <ShieldAlert size={20} aria-hidden className="mx-1.5 shrink-0 text-warning" />
        <ApCard.Who>
          <ApCard.Title>{routine ?? t("flows.run.title")}</ApCard.Title>
          <ApCard.Meta>{t("flows.uncertain.context")} · {t("flows.uncertain.title")} · {formatAge(step.at)}</ApCard.Meta>
        </ApCard.Who>
      </ApCard.Head>
      <ApCard.Actions>
        <Button variant={lead ? "primary" : "secondary"} size="sm" className={ACTION} onPress={onOpen}>{t("flows.uncertain.open")}</Button>
      </ApCard.Actions>
    </ApCard>
  )
}

/** A finished meeting whose actions and questions still wait for the person to accept or dismiss them. */
function MeetingCard({ meeting, lead, onOpen }: { meeting: MeetingPending; lead: boolean; onOpen: () => void }) {
  return (
    <ApCard look="row">
      <ApCard.Head>
        <ApCard.Who>
          <ApCard.Title>{meeting.title || mm("meetingDetails")}</ApCard.Title>
          <ApCard.Meta>{mm("pendingPoints", { count: meeting.open })}</ApCard.Meta>
        </ApCard.Who>
      </ApCard.Head>
      <ApCard.Actions>
        <Button variant={lead ? "primary" : "secondary"} size="sm" className={ACTION} onPress={onOpen}>{mm("review")}</Button>
      </ApCard.Actions>
    </ApCard>
  )
}

function YoursCard({ task, lead, onReview, onDone }: { task: Task; lead: boolean; onReview: () => void; onDone: () => void }) {
  const { agents } = useShell()
  const index = agents.findIndex((a) => a.id === task.agentId)
  return (
    <ApCard look="row">
      <ApCard.Head>
        <AgentFace name={agentName(agents, task.agentId)} color={agents[index]?.color} position={Math.max(index, 0)} size={32} />
        <ApCard.Who>
          <ApCard.Title>{task.title}</ApCard.Title>
          <ApCard.Meta>{[agentName(agents, task.agentId), t("tasks.state.yours"), formatAge(task.updatedAt)].filter(Boolean).join(" · ")}</ApCard.Meta>
        </ApCard.Who>
      </ApCard.Head>
      <ApCard.Actions>
        <Button variant="ghost" size="sm" className={cx(ACTION, "font-normal text-fg-muted")} onPress={onDone}>{t("tasks.markDone")}</Button>
        <Button variant={lead ? "primary" : "secondary"} size="sm" className={cx(ACTION, "min-w-24 phone:-order-1")} onPress={onReview}>{t("tasks.review")}</Button>
      </ApCard.Actions>
    </ApCard>
  )
}

function PastRow({ past, unread, onOpen }: { past: Past; unread: boolean; onOpen: () => void }) {
  const { agents } = useShell()
  const index = agents.findIndex((a) => a.id === past.agentId)
  return (
    <>
      <button type="button" data-unread={unread || undefined} onClick={onOpen} className="group flex min-h-(--row-h) w-full cursor-default items-center gap-3.5 border-0 bg-transparent px-5 py-3 text-left text-inherit [font:inherit] transition-colors duration-(--dur-fast) hover:bg-hover active:bg-select phone:px-0">
        <AgentFace name={agentName(agents, past.agentId)} color={agents[index]?.color} position={Math.max(index, 0)} size={28} />
        <span className="flex min-w-0 flex-1 flex-col">
          <ApCard.Title className="text-fg-muted group-data-[unread]:text-fg">{past.needsYou ? <ShieldAlert size={14} aria-hidden className="mr-1.5 inline align-[-2px] text-warning" /> : null}{past.title}</ApCard.Title>
          <ApCard.Meta>{past.meta}</ApCard.Meta>
        </span>
        <time className="flex-none text-small text-fg-muted tabular-nums">{formatTime(past.at)}</time>
        {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: aria-label is set only together with role="img" (an unread dot); otherwise the dot is aria-hidden. */}
        <i className={cx("size-2 flex-none rounded-full", unread && "bg-accent")} role={unread ? "img" : undefined} aria-label={unread ? t("notifications.unread") : undefined} aria-hidden={unread ? undefined : true} data-unread={unread || undefined} />
      </button>
    </>
  )
}
