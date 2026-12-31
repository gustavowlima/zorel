// The Actions tab of a meeting: what there is to act on from the transcript, actions and questions (decisions and risks are
// left to the notes). Open ones can be accepted one by one or all together: accepting hands them to the agent, which decides what they
// become (a task, a reminder, a note, a meeting) and creates only what the person approves. The points can be made again from the transcript.
import { engine } from "../../engine"
import type { MeetingDetail } from "@zorel/client"
import { Button, IconButton, Pill, SideGroup, Spinner, Tooltip, cx } from "@zorel/ui"
import { Check, Info, Refresh, Undo } from "@zorel/icons"
import { useState } from "react"
import { useNavigate } from "react-router"
import { FadeScroll } from "../../components/fade-scroll"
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
    <div className="flex min-h-0 flex-1 flex-col">
      {(extracting || failed || started) && (
        <div className="grid flex-none gap-2 border-b border-border px-4 py-3 text-small text-fg-muted">
          {extracting && <span role="status" className="flex items-center gap-2"><Spinner label={mm("extracting")} />{mm("extracting")}</span>}
          {failed && <p className="m-0 text-danger" role="alert">{mm("pointsFailed")}</p>}
          {started && (
            <div role="status" className="flex items-center justify-between gap-3">
              {mm("startedTask")}
              <Button size="sm" onPress={() => navigate(`/chat/${encodeURIComponent(started)}`)}>{mm("openTask")}</Button>
            </div>
          )}
        </div>
      )}
      <FadeScroll className="min-h-0 flex-1">
        {items.length === 0
          ? !extracting && (
            <div className="grid content-start justify-items-start gap-1 p-4">
              <h3 className="m-0 text-body leading-body font-medium">{mm("noPoints")}</h3>
              <p className="m-0 text-small leading-small text-fg-muted">{mm("noPointsHint")}</p>
              {detail.segments.length > 0 && <Button size="sm" className="mt-3" onPress={() => void again()}>{mm("extractAgain")}</Button>}
            </div>
          )
          : SECTIONS.map((kind) => {
            const rows = items.filter((item) => item.kind === kind)
            if (rows.length === 0) return null
            return (
              <SideGroup key={kind} title={mm(`kind.${kind}`)} count={rows.length}>
                <ul className="m-0 list-none divide-y divide-border p-0">
                  {rows.map((item) => (
                    <li key={item.id} className="grid gap-1.5 py-3 first:pt-1 last:pb-0">
                      {/* The row says what will be done; the point as it was noted is one hover away. */}
                      <div className="flex items-start justify-between gap-2">
                        <span className={cx("select-text text-body-sm leading-(--leading-small) [overflow-wrap:anywhere]", item.status === "open" ? "text-fg" : "text-fg-muted", item.status === "dismissed" && "line-through")}>{item.proposal ?? item.text}</span>
                        {item.proposal && (
                          <Tooltip delay={150} text={<span className="block max-w-72">{item.text}</span>}>
                            <IconButton icon={Info} size="sm" label={mm("original")} className="-my-0.5 -mr-1.5 flex-none" />
                          </Tooltip>
                        )}
                      </div>
                      <div className="flex min-h-(--control-h-sm) flex-wrap items-center justify-between gap-2">
                        <span className="flex min-w-0 flex-wrap items-center gap-1.5 text-small text-fg-muted">
                          {item.source !== "model" && <Pill>{mm(`source.${item.source}`)}</Pill>}
                          {[item.owner, item.due !== null && day(item.due)].filter(Boolean).join(" · ")}
                        </span>
                        <span className="-mr-1.5 ml-auto flex items-center gap-1">
                          {item.status === "accepted" && <span className="mr-1.5 inline-flex items-center gap-1.5 text-small text-success"><Check size={14} aria-hidden />{mm("accepted")}</span>}
                          {item.status === "dismissed" && <IconButton icon={Undo} size="sm" label={mm("restore")} isDisabled={busy} onPress={() => void status([item.id], "open")} />}
                          {item.status === "open" && (
                            <>
                              <Button size="sm" variant="ghost" isDisabled={busy} onPress={() => void status([item.id], "dismissed")}>{mm("dismiss")}</Button>
                              <Button size="sm" className="mr-1.5" isDisabled={busy} onPress={() => void accept([item.id])}>{mm("accept")}</Button>
                            </>
                          )}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              </SideGroup>
            )
          })}
      </FadeScroll>
      {items.length > 0 && (
        <footer className="flex flex-none items-center gap-2 border-t border-border px-4 py-3">
          <span className="mr-auto text-small text-fg-muted">{mm("openCount", { count: open.length })}</span>
          <IconButton icon={Refresh} label={mm("extractAgain")} isDisabled={extracting || detail.segments.length === 0} onPress={() => void again()} />
          {open.length > 0 && <Button variant="primary" isDisabled={extracting} onPress={() => void accept(open.map((item) => item.id))}>{mm("acceptAll")}</Button>}
        </footer>
      )}
    </div>
  )
}
