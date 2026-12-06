// Notifications (GPUI screens/inbox.rs): on top what waits on the person ("Waiting on you": approval and question
// cards, the Check cards and the tasks in Your turn); below, today's history (tasks closed, requests that expired) with
// an unread dot and "Mark all as read" (this session only). All / Unread filter the history. Deciding here is the same
// as deciding in the chat.
// Like the GPUI inbox, a long list builds only the rows in view (the waiting cards and the history; short ones render plainly).
import { formatTime, t } from "@zorel/i18n"
import { AgentFace, Button, Card, EmptyState, Note, Page, Segmented, Skeleton } from "@zorel/ui"
import { ShieldAlert } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { useNavigate } from "react-router"
import { engine } from "../../engine"
import { VirtualRows } from "../../components/virtual-rows"
import { useResource } from "../../state/resource"
import { agentName } from "../../shell/labels"
import { paths } from "../../shell/navigation"
import { isYours, workChat } from "../../shell/rules"
import { useShell } from "../../shell/store"
import type { Task, UncertainStep } from "../../shell/types"
import { ApprovalCard } from "./approval-card"
import { history, type Past } from "./history"
import { TopBar } from "../../shell/top-bar"
import "./inbox.css"

type Filter = "all" | "pending" | "unread"

/** A card's height before it is measured. */
const CARD_PX = 120
const PAST_PX = 56

type Waiting = { at: number; key: string } & ({ kind: "card"; id: string } | { kind: "check"; step: UncertainStep })

type Card = Waiting | { kind: "yours"; task: Task }

export default function Inbox() {
  const shell = useShell()
  const navigate = useNavigate()
  const [filter, setFilter] = useState<Filter>("all")
  const [readBefore, setReadBefore] = useState(0)
  const [problem, setProblem] = useState<string>()
  const closed = useResource(() => engine.approvals.closedTasks(), ["tasks"])
  const expired = useResource(() => engine.approvals.expired())
  const uncertain = useResource(() => engine.approvals.uncertainSteps(), ["routines"])
  const routines = useResource(() => engine.workspaces.routines(), ["routines"])

  // Approvals come and go with chat statuses: the shell reads them again, and so do the requests that expired.
  const first = useRef(true)
  useEffect(() => {
    if (first.current) return void (first.current = false)
    expired.reload()
    uncertain.reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload functions are stable
  }, [shell.approvals])

  const decide = (id: string, outcome: "approved" | "always" | "denied", reason?: string) => {
    setProblem(undefined)
    engine.approvals.decide(id, outcome, reason).then(shell.reloadApprovals, (e: Error) => setProblem(e.message))
  }
  const openChat = (chatId: string) => navigate(paths.chat(chatId))

  const checks = uncertain.state.kind === "ready" ? uncertain.state.data : []
  const waiting: Waiting[] = [
    ...shell.needsYou.map((a): Waiting => ({ at: a.createdAt, key: a.id, kind: "card", id: a.id })),
    ...checks.map((step): Waiting => ({ at: step.at, key: `check-${step.runId}-${step.stepId}`, kind: "check", step }))
  ].sort((a, b) => b.at - a.at)
  const yours = shell.tasks.filter(isYours).sort((a, b) => b.updatedAt - a.updatedAt)
  const past = history(
    closed.state.kind === "ready" ? closed.state.data : [],
    expired.state.kind === "ready" ? expired.state.data : [],
    shell.agents,
    shell.chats,
    Date.now()
  )
    .map((p) => ({ past: p, unread: p.at > readBefore }))
    .filter((p) => filter === "all" || (filter === "unread" && p.unread))
  const cards: Card[] = [...waiting, ...yours.map((task): Card => ({ kind: "yours", task }))]
  const firstCard = waiting.find((w) => w.kind === "card")?.key

  const empty = waiting.length + yours.length === 0 && past.length === 0
  return (
    <Page className="ib" aria-label={t("notifications.title")}>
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
      {shell.failed && <Note tone="danger">{t("common.loadFailed")}: {shell.failed}</Note>}
      {problem && <Note tone="danger">{problem}</Note>}
      {!shell.loaded && !shell.failed && <Skeleton rows={4} label={t("common.loading")} />}
      {shell.loaded && empty && (
        <EmptyState scene="inbox" title={t("inbox.empty")} hint={t("inbox.emptyDesc")} />
      )}
      {waiting.length + yours.length > 0 && (
        <>
          <GroupHead title={t("notifications.waiting")} count={waiting.length + yours.length} note={t("notifications.waitingNote")} />
          <VirtualRows
            items={cards}
            className="ib-cards"
            getKey={(c) => (c.kind === "yours" ? `yours-${c.task.id}` : c.key)}
            estimate={CARD_PX}
            render={(c) =>
              c.kind === "yours" ? (
                <YoursCard task={c.task} onReview={() => openChat(workChat(c.task))} onDone={() => engine.approvals.closeTask(c.task.id).then(() => {}, (e: Error) => setProblem(e.message))} />
              ) : c.kind === "card" ? (
                <ApprovalCard approval={shell.needsYou.find((a) => a.id === c.id)!} onDecide={decide} onOpenChat={openChat} focus={c.key === firstCard} />
              ) : (
                <CheckCard step={c.step} routine={routines.state.kind === "ready" ? routines.state.data.find((r) => r.id === c.step.routineId)?.name : undefined} onOpen={() => navigate(`/routines/${c.step.routineId}/runs/${c.step.runId}`)} />
              )
            }
          />
        </>
      )}
      {past.length > 0 && (
        <>
          <GroupHead
            title={t("notifications.today")}
            action={past.some((p) => p.unread) && <Button variant="link" onPress={() => setReadBefore(Date.now())}>{t("notifications.markAllRead")}</Button>}
          />
          <VirtualRows list className="ib-past" items={past} getKey={({ past: p }) => p.key} estimate={PAST_PX} render={({ past: p, unread }) => <PastRow past={p} unread={unread} onOpen={() => openChat(p.chatId)} />} />
        </>
      )}
      {shell.loaded && !empty && <p className="ib-end">{t("inbox.thatsAll")}</p>}
    </Page>
  )
}

function GroupHead({ title, count, note, action }: { title: string; count?: number; note?: string; action?: React.ReactNode }) {
  return (
    <div className="ib-group">
      <h2>{title}</h2>
      {count ? <span className="ib-count">{count}</span> : null}
      {note && <span className="ib-note">· {note}</span>}
      <span className="ap-grow" />
      {action}
    </div>
  )
}

function CheckCard({ step, routine, onOpen }: { step: UncertainStep; routine?: string; onOpen: () => void }) {
  return (
    <Card className="ap-card ib-row">
      <div className="ap-head">
        <ShieldAlert size={20} aria-hidden className="ib-shield" />
        <div className="ap-who">
          <span className="ap-title">{routine ?? t("flows.run.title")}</span>
          <span className="ap-meta">{t("flows.uncertain.context")} · {t("flows.uncertain.title")}</span>
        </div>
      </div>
      <div className="ap-actions">
        <Button variant="secondary" size="sm" onPress={onOpen}>{t("flows.uncertain.open")}</Button>
      </div>
    </Card>
  )
}

function YoursCard({ task, onReview, onDone }: { task: Task; onReview: () => void; onDone: () => void }) {
  const { agents } = useShell()
  const index = agents.findIndex((a) => a.id === task.agentId)
  return (
    <Card className="ap-card ib-row">
      <div className="ap-head">
        <AgentFace name={agentName(agents, task.agentId)} color={agents[index]?.color} position={Math.max(index, 0)} size={28} />
        <div className="ap-who">
          <span className="ap-title">{task.title}</span>
          <span className="ap-meta">{agentName(agents, task.agentId)}</span>
        </div>
      </div>
      <div className="ap-actions">
        <Button variant="secondary" size="sm" onPress={onDone}>{t("tasks.markDone")}</Button>
        <Button variant="secondary" size="sm" onPress={onReview}>{t("tasks.review")}</Button>
        <span className="ib-yours"><i aria-hidden />{t("tasks.state.yours")}</span>
      </div>
    </Card>
  )
}

function PastRow({ past, unread, onOpen }: { past: Past; unread: boolean; onOpen: () => void }) {
  const { agents } = useShell()
  const index = agents.findIndex((a) => a.id === past.agentId)
  return (
    <>
      <button type="button" className="ib-past-row" data-unread={unread || undefined} onClick={onOpen}>
        <AgentFace name={agentName(agents, past.agentId)} color={agents[index]?.color} position={Math.max(index, 0)} size={28} />
        <span className="ap-who">
          <span className="ap-title">{past.title}</span>
          <span className="ap-meta">{past.meta}</span>
        </span>
        <time className="ib-time">{formatTime(past.at)}</time>
        <i className="ib-dot" role={unread ? "img" : undefined} aria-label={unread ? t("notifications.unread") : undefined} aria-hidden={unread ? undefined : true} data-unread={unread || undefined} />
      </button>
    </>
  )
}
