// The Actions tab of a meeting: the points the model took from the transcript (actions, questions, decisions, risks). Open
// actions and questions can be accepted one by one or all together: accepting offers them to an agent as one suggestion for the
// chosen destination (a task, a reminder, a document, a new document, a meeting), and the agent creates only what the person
// approves. The points can be made again from the transcript.
import { engine } from "../../engine"
import { type MeetingDetail, type MeetingItem, type MeetingItemDestination } from "@zorel/client"
import { Button, EmptyState, IconButton, Menu, Pill, Spinner } from "@zorel/ui"
import { Check, ChevronDown, Close, Refresh, Undo } from "@zorel/icons"
import { t } from "@zorel/i18n"
import { useState } from "react"
import { useNavigate } from "react-router"
import { callable, lastUsed } from "../tasks/rules"
import { mm } from "./meeting-bot-messages"

const DESTINATIONS: readonly MeetingItemDestination[] = ["task", "reminder", "document", "newDocument", "meeting", "any"]
const SECTIONS = ["action", "question", "decision", "risk"] as const
const ACTIONABLE = new Set<MeetingItem["kind"]>(["action", "question"])
const day = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short" })

/** The Accept menu: where the chosen points go. */
function AcceptMenu({ label, trigger, onPick }: { label: string; trigger: React.ReactNode; onPick: (destination: MeetingItemDestination) => void }) {
  return (
    <Menu trigger={trigger} items={DESTINATIONS.map((id) => ({ type: "item" as const, id, label: mm(`to.${id}`) }))} onAction={(id) => onPick(id as MeetingItemDestination)} />
  )
}

export function MeetingPoints({ detail, onDetail }: { detail: MeetingDetail; onDetail: (detail: MeetingDetail) => void }) {
  const navigate = useNavigate()
  const id = detail.meeting.id
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const extracting = detail.notesStatus === "generating" || busy
  const open = detail.items.filter((item) => item.status === "open" && ACTIONABLE.has(item.kind))
  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    setFailed(false)
    try {
      await work()
    } catch (error) {
      console.error("meeting points:", error)
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  const accept = (ids: string[], destination: MeetingItemDestination) => run(async () => {
    const [agents, chats] = await Promise.all([engine.agents.list(), engine.tasks.chats()])
    const agent = lastUsed(chats, callable(agents, null).map((a) => a.id))
    if (!agent) throw new Error("no agent to hand the points to")
    const { suggestionId } = await engine.meetings.acceptItems(id, ids, destination)
    const { chatId } = await engine.tasks.startSuggestion(suggestionId, agent)
    onDetail(await engine.meetings.detail(id))
    navigate(`/chat/${encodeURIComponent(chatId)}`)
  })
  const status = (ids: string[], next: "open" | "dismissed") => run(async () => onDetail(await engine.meetings.setItemsStatus(id, ids, next)))
  const again = () => run(async () => onDetail(await engine.meetings.extractItems(id)))

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <span role="status" className="flex min-h-(--control-h-sm) items-center gap-2 text-small text-fg-muted">
          {extracting ? <><Spinner label={mm("extracting")} />{mm("extracting")}</> : detail.items.length > 0 && mm("openCount", { count: open.length })}
        </span>
        <div className="flex items-center gap-1">
          <IconButton icon={Refresh} label={mm("extractAgain")} isDisabled={extracting || detail.segments.length === 0} onPress={() => void again()} />
          {open.length > 0 && (
            <AcceptMenu label={mm("acceptAll")} onPick={(destination) => void accept(open.map((item) => item.id), destination)}
              trigger={<Button size="sm" variant="primary" isDisabled={extracting}>{mm("acceptAll")}<ChevronDown size={14} aria-hidden /></Button>} />
          )}
        </div>
      </div>
      {failed && <p className="m-0 text-small text-danger" role="alert">{mm("pointsFailed")}</p>}
      <div className="-mx-4 min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 @min-[52rem]:-mx-6 @min-[52rem]:px-6">
        {detail.items.length === 0
          ? !extracting && (
            <EmptyState scene="tasks" title={mm("noPoints")} hint={mm("noPointsHint")}
              action={detail.segments.length > 0 && <Button size="sm" variant="secondary" onPress={() => void again()}>{mm("extractAgain")}</Button>} />
          )
          : SECTIONS.map((kind) => {
            const rows = detail.items.filter((item) => item.kind === kind)
            if (rows.length === 0) return null
            return (
              <section key={kind} className="mb-5 grid gap-1">
                <h4 className="m-0 mb-1 text-label font-semibold tracking-wide text-fg-muted uppercase">{mm(`kind.${kind}`)}</h4>
                {rows.map((item) => (
                  <div key={item.id} className="flex items-start gap-3 rounded-item py-2 hover:bg-hover">
                    <div className="grid min-w-0 flex-1 gap-1">
                      <span className={item.status === "dismissed" ? "text-fg-muted line-through" : "text-fg"}>{item.text}</span>
                      {(item.owner || item.due !== null || item.source !== "model") && (
                        <span className="flex flex-wrap gap-1.5">
                          {item.source !== "model" && <Pill tone="accent">{mm(`source.${item.source}`)}</Pill>}
                          {item.owner && <Pill tone="neutral">{item.owner}</Pill>}
                          {item.due !== null && <Pill tone="neutral">{day(item.due)}</Pill>}
                        </span>
                      )}
                    </div>
                    {item.status === "accepted" && <Pill tone="success"><Check size={12} aria-hidden />{mm("accepted")}</Pill>}
                    {item.status === "dismissed" && <IconButton icon={Undo} label={mm("restore")} isDisabled={busy} onPress={() => void status([item.id], "open")} />}
                    {item.status === "open" && ACTIONABLE.has(item.kind) && (
                      <>
                        <AcceptMenu label={mm("accept")} onPick={(destination) => void accept([item.id], destination)}
                          trigger={<Button size="sm" isDisabled={busy}>{mm("accept")}<ChevronDown size={14} aria-hidden /></Button>} />
                        <IconButton icon={Close} label={mm("dismiss")} isDisabled={busy} onPress={() => void status([item.id], "dismissed")} />
                      </>
                    )}
                  </div>
                ))}
              </section>
            )
          })}
      </div>
    </div>
  )
}
