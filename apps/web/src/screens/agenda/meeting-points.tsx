// The Actions tab of a meeting: what there is to act on from the transcript, actions and questions (decisions and risks are
// left to the notes). Open ones can be accepted one by one or all together: accepting hands them to the agent, which decides what they
// become (a task, a reminder, a note, a meeting) and creates only what the person approves. The points can be made again from the transcript.
import { engine } from "../../engine"
import { type MeetingDetail, type MeetingItem } from "@zorel/client"
import { Button, EmptyState, IconButton, Pill, Spinner, Tooltip } from "@zorel/ui"
import { Check, Close, Info, Refresh, Undo } from "@zorel/icons"
import { t } from "@zorel/i18n"
import { useState } from "react"
import { useNavigate } from "react-router"
import { callable, lastUsed } from "../tasks/rules"
import { mm } from "./meeting-bot-messages"

const SECTIONS = ["action", "question"] as const
const day = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short" })

export function MeetingPoints({ detail, onDetail }: { detail: MeetingDetail; onDetail: (detail: MeetingDetail) => void }) {
  const navigate = useNavigate()
  const id = detail.meeting.id
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [started, setStarted] = useState<string | null>(null) // the task the points went to: it runs in the background
  const extracting = detail.notesStatus === "generating" || busy
  const items = detail.items.filter((item) => SECTIONS.some((kind) => kind === item.kind))
  const open = items.filter((item) => item.status === "open")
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
  const accept = (ids: string[]) => run(async () => {
    const [agents, chats] = await Promise.all([engine.agents.list(), engine.tasks.chats()])
    const agent = lastUsed(chats, callable(agents, null).map((a) => a.id))
    if (!agent) throw new Error("no agent to hand the points to")
    const { suggestionId } = await engine.meetings.acceptItems(id, ids)
    const { chatId } = await engine.tasks.startSuggestion(suggestionId, agent)
    onDetail(await engine.meetings.detail(id))
    setStarted(chatId)
  })
  const status = (ids: string[], next: "open" | "dismissed") => run(async () => onDetail(await engine.meetings.setItemsStatus(id, ids, next)))
  const again = () => run(async () => onDetail(await engine.meetings.extractItems(id)))

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <span role="status" className="flex min-h-(--control-h-sm) items-center gap-2 text-small text-fg-muted">
          {extracting ? <><Spinner label={mm("extracting")} />{mm("extracting")}</> : items.length > 0 && mm("openCount", { count: open.length })}
        </span>
        <div className="flex items-center gap-1">
          <IconButton icon={Refresh} label={mm("extractAgain")} isDisabled={extracting || detail.segments.length === 0} onPress={() => void again()} />
          {open.length > 0 && (
            <Button size="sm" variant="primary" isDisabled={extracting} onPress={() => void accept(open.map((item) => item.id))}>{mm("acceptAll")}</Button>
          )}
        </div>
      </div>
      {failed && <p className="m-0 text-small text-danger" role="alert">{mm("pointsFailed")}</p>}
      {started && (
        <div role="status" className="flex shrink-0 items-center justify-between gap-2 rounded-card border border-border bg-surface px-3 py-2 text-small text-fg-muted">
          {mm("startedTask")}
          <Button size="sm" variant="secondary" onPress={() => navigate(`/chat/${encodeURIComponent(started)}`)}>{mm("openTask")}</Button>
        </div>
      )}
      <div className="-mx-4 min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 @min-[52rem]:-mx-6 @min-[52rem]:px-6">
        {items.length === 0
          ? !extracting && (
            <EmptyState scene="tasks" title={mm("noPoints")} hint={mm("noPointsHint")}
              action={detail.segments.length > 0 && <Button size="sm" variant="secondary" onPress={() => void again()}>{mm("extractAgain")}</Button>} />
          )
          : SECTIONS.map((kind) => {
            const rows = items.filter((item) => item.kind === kind)
            if (rows.length === 0) return null
            return (
              <section key={kind} className="mb-5 grid gap-2">
                <h4 className="m-0 mb-1 text-label font-semibold tracking-wide text-fg-muted uppercase">{mm(`kind.${kind}`)}</h4>
                {rows.map((item) => (
                  <div key={item.id} className="grid gap-2 rounded-card border border-border bg-surface p-3">
                    {/* The card says what will be done; the point as it was noted is one hover away. */}
                    <div className="flex items-start justify-between gap-2">
                      <span className={item.status === "dismissed" ? "text-fg-muted line-through" : "text-fg"}>{item.proposal ?? item.text}</span>
                      {item.proposal && (
                        <Tooltip delay={150} text={<span className="block max-w-72">{item.text}</span>}>
                          <IconButton icon={Info} label={mm("original")} />
                        </Tooltip>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="flex flex-wrap items-center gap-1.5">
                        {item.source !== "model" && <Pill tone="accent">{mm(`source.${item.source}`)}</Pill>}
                        {(item.owner || item.due !== null) && <span className="text-small text-fg-muted">{[item.owner, item.due !== null && day(item.due)].filter(Boolean).join(" · ")}</span>}
                      </span>
                      <span className="ml-auto flex items-center gap-1">
                        {item.status === "accepted" && <Pill tone="success"><Check size={12} aria-hidden />{mm("accepted")}</Pill>}
                        {item.status === "dismissed" && <IconButton icon={Undo} label={mm("restore")} isDisabled={busy} onPress={() => void status([item.id], "open")} />}
                        {item.status === "open" && (
                          <>
                            <IconButton icon={Close} label={mm("dismiss")} isDisabled={busy} onPress={() => void status([item.id], "dismissed")} />
                            <Button size="sm" isDisabled={busy} onPress={() => void accept([item.id])}>{mm("accept")}</Button>
                          </>
                        )}
                      </span>
                    </div>
                  </div>
                ))}
              </section>
            )
          })}
      </div>
    </div>
  )
}
