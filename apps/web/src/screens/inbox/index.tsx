// Notifications (GPUI screens/inbox.rs): on top what waits on the person ("Waiting on you": approval and question
// cards, the Check cards and the tasks in Your turn); below, the last week by day (tasks closed, requests that expired,
// what stopped and went on), today's with an unread dot and "Mark all as read" (this session only). All / Unread filter the history. Deciding here is the same
// as deciding in the chat.
// Like the GPUI inbox, a long list builds only the rows in view (the waiting cards and the history; short ones render plainly).
import { formatTime, t } from "@zorel/i18n"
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
import { ROW_LIST, ROW_RULE } from "../row-list"

type Filter = "all" | "pending" | "unread"

/** A card's height before it is measured. */
const CARD_PX = 120
const PAST_PX = 56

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
  const cards = [...shell.reviews, ...meetings.map((meeting) => ({ kind: "meeting" as const, key: `meeting-${meeting.meetingId}`, meeting }))]
  const targetIndex = target === null ? -1 : cards.findIndex((c) => c.kind === "card" && c.key === target)
  // The one solid Approve goes to the card asked for, else to the newest.
  const firstCard = targetIndex >= 0 ? target : cards.find((w) => w.kind === "card")?.key
  // What was decided here is not news.
  const gone = shell.loaded && target !== null && targetIndex < 0 && !decided.current.has(target)

  const empty = cards.length === 0 && past.length === 0
  return (
    <Page className="min-h-full gap-3" aria-label={t("notifications.title")}>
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
        <>
          <GroupHead title={t("notifications.waiting")} count={cards.length} note={t("notifications.waitingNote")} />
          <VirtualRows
            items={cards}
            className={ROW_LIST}
            rowClassName={ROW_RULE}
            getKey={(c) => c.key}
            estimate={CARD_PX}
            reveal={shell.loaded && targetIndex >= 0 ? targetIndex : undefined}
            render={(c) =>
              c.kind === "meeting" ? (
                <MeetingCard meeting={c.meeting} onOpen={() => navigate(`/agenda?requests=${encodeURIComponent(c.meeting.meetingId)}&tab=actions`)} />
              ) : c.kind === "yours" ? (
                <YoursCard task={c.task} onReview={() => openChat(workChat(c.task))} onDone={() => engine.approvals.closeTask(c.task.id).then(() => {}, (e: Error) => setProblem(e.message))} />
              ) : c.kind === "card" ? (
                <Target approval={c.approval} selected={c.key === target} done={focused}>
                  <ApprovalCard approval={c.approval} onDecide={decide} onOpenChat={openChat} focus={c.key === firstCard} list />
                </Target>
              ) : (
                <CheckCard step={c.step} routine={routines.state.kind === "ready" ? routines.state.data.find((r) => r.id === c.step.routineId)?.name : undefined} onOpen={() => navigate(`/routines/${c.step.routineId}/runs/${c.step.runId}`)} />
              )
            }
          />
        </>
      )}
      {groupByDay(past, Date.now()).map(({ day, entries }) => (
        <Fragment key={day}>
          <GroupHead
            title={day}
            action={entries.some((p) => p.unread) && <Button variant="link" onPress={() => setReadBefore(Date.now())}>{t("notifications.markAllRead")}</Button>}
          />
          <VirtualRows list className={ROW_LIST} rowClassName={ROW_RULE} items={entries} getKey={({ past: p }) => p.key} estimate={PAST_PX} render={({ past: p, unread }) => <PastRow past={p} unread={unread} onOpen={() => openChat(p.chatId)} />} />
        </Fragment>
      ))}
      {shell.loaded && !shell.retryReviews && !shell.reviewsLoading && !empty && <p className="m-0 mt-3 text-center text-small text-fg-muted">{t("inbox.thatsAll")}</p>}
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
    <section ref={box} tabIndex={-1} aria-current="true" aria-label={approval.summary} className="bg-accent-faint outline-2 -outline-offset-2 outline-accent">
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

function GroupHead({ title, count, note, action }: { title: string; count?: number; note?: string; action?: ReactNode }) {
  return (
    <div className="mt-1.5 -mb-1 flex min-h-(--control-h-xs) items-center gap-2 px-1">
      <h2 className="m-0 flex-none text-small font-semibold text-fg-secondary">{title}</h2>
      {count ? <span className="inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-wait-soft px-1.25 text-label font-semibold text-warning tabular-nums">{count}</span> : null}
      {note && <span className="truncate text-label font-medium text-fg-dim">· {note}</span>}
      <span className="flex-1" />
      {action}
    </div>
  )
}

function CheckCard({ step, routine, onOpen }: { step: UncertainStep; routine?: string; onOpen: () => void }) {
  return (
    <ApCard look="row">
      <ApCard.Head>
        <ShieldAlert size={20} aria-hidden className="text-warning" />
        <ApCard.Who>
          <ApCard.Title>{routine ?? t("flows.run.title")}</ApCard.Title>
          <ApCard.Meta>{t("flows.uncertain.context")} · {t("flows.uncertain.title")}</ApCard.Meta>
        </ApCard.Who>
      </ApCard.Head>
      <ApCard.Actions>
        <Button variant="secondary" size="xs" onPress={onOpen}>{t("flows.uncertain.open")}</Button>
      </ApCard.Actions>
    </ApCard>
  )
}

/** A finished meeting whose actions and questions still wait for the person to accept or dismiss them. */
function MeetingCard({ meeting, onOpen }: { meeting: MeetingPending; onOpen: () => void }) {
  return (
    <ApCard look="row">
      <ApCard.Head>
        <ApCard.Who>
          <ApCard.Title>{meeting.title || mm("meetingDetails")}</ApCard.Title>
          <ApCard.Meta>{mm("pendingPoints", { count: meeting.open })}</ApCard.Meta>
        </ApCard.Who>
      </ApCard.Head>
      <ApCard.Actions>
        <Button variant="secondary" size="xs" onPress={onOpen}>{mm("review")}</Button>
      </ApCard.Actions>
    </ApCard>
  )
}

function YoursCard({ task, onReview, onDone }: { task: Task; onReview: () => void; onDone: () => void }) {
  const { agents } = useShell()
  const index = agents.findIndex((a) => a.id === task.agentId)
  return (
    <ApCard look="row">
      <ApCard.Head>
        <AgentFace name={agentName(agents, task.agentId)} color={agents[index]?.color} position={Math.max(index, 0)} size={28} />
        <ApCard.Who>
          <ApCard.Title>{task.title}</ApCard.Title>
          <ApCard.Meta>{agentName(agents, task.agentId)}</ApCard.Meta>
        </ApCard.Who>
      </ApCard.Head>
      <ApCard.Actions>
        <Button variant="secondary" size="xs" onPress={onDone}>{t("tasks.markDone")}</Button>
        <Button variant="secondary" size="xs" onPress={onReview}>{t("tasks.review")}</Button>
        <span className="ml-1 inline-flex items-center gap-1.5 phone:hidden text-small-sm font-medium whitespace-nowrap text-accent-text"><i aria-hidden className="size-1.75 rounded-full inset-ring-2 inset-ring-current" />{t("tasks.state.yours")}</span>
      </ApCard.Actions>
    </ApCard>
  )
}

function PastRow({ past, unread, onOpen }: { past: Past; unread: boolean; onOpen: () => void }) {
  const { agents } = useShell()
  const index = agents.findIndex((a) => a.id === past.agentId)
  return (
    <>
      <button type="button" data-unread={unread || undefined} onClick={onOpen} className="group flex min-h-(--row-h) w-full cursor-default items-center gap-3 border-0 bg-transparent px-3.5 py-2.5 text-left text-inherit [font:inherit] transition-colors duration-(--dur-fast) hover:bg-hover">
        <AgentFace name={agentName(agents, past.agentId)} color={agents[index]?.color} position={Math.max(index, 0)} size={28} />
        <span className="flex min-w-0 flex-1 flex-col">
          <ApCard.Title className="text-body-sm leading-small text-fg-secondary group-data-[unread]:text-fg">{past.needsYou ? <ShieldAlert size={14} aria-hidden className="mr-1.5 inline align-[-2px] text-warning" /> : null}{past.title}</ApCard.Title>
          <ApCard.Meta className="text-small-sm leading-label">{past.meta}</ApCard.Meta>
        </span>
        <time className="flex-none text-small-sm text-fg-muted tabular-nums">{formatTime(past.at)}</time>
        {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: aria-label is set only together with role="img" (an unread dot); otherwise the dot is aria-hidden. */}
        <i className={cx("size-2 flex-none rounded-full", unread && "bg-accent")} role={unread ? "img" : undefined} aria-label={unread ? t("notifications.unread") : undefined} aria-hidden={unread ? undefined : true} data-unread={unread || undefined} />
      </button>
    </>
  )
}
