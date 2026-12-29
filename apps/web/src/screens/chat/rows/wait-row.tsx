// What an agent waits for (spec 063), as one quiet line under the reply that left it. A command it left running: what it is,
// for how long, and Stop; ended, it says how; a press opens what it prints beside the chat. A time: when, and Cancel; it has
// no output, so a press opens nothing.
import { Clock, Terminal } from "@zorel/icons"
import { Button, cx } from "@zorel/ui"
import { clock, time } from "../../agenda/format"
import { useChatCtx } from "../chat-context"
import { m } from "../messages"
import type { Wait } from "../types"
import { BARE } from "./parts"
import { Elapsed, spent } from "./work-card"

/** A time: when it is, or when the agent went on, with the day when that isn't today. Nothing runs, so anything else is a cancel. */
function timeText(state: Wait["state"], until: number, endedAt: number | null): string {
  if (state !== "running" && state !== "ended") return m("waitCancelled")
  const at = state === "ended" ? (endedAt ?? until) : until
  const when = time(at, Date.now())
  const today = when === clock(at)
  if (state === "running") return m(today ? "waitAt" : "waitAtDay", { time: when })
  return m(today ? "waitWentOn" : "waitWentOnDay", { time: when })
}

/** How it stands, in words. */
function waitText(wait: Pick<Wait, "state" | "exitCode" | "startedAt" | "endedAt" | "until">): string {
  if (wait.until != null) return timeText(wait.state, wait.until, wait.endedAt)
  if (wait.state === "running") return m("waitRunning")
  if (wait.state !== "ended") return m(`wait_${wait.state}`)
  if (wait.exitCode === null) return m("waitNoRun")
  return m(wait.exitCode === 0 ? "waitEnded" : "waitFailed", { time: spent((wait.endedAt ?? wait.startedAt) - wait.startedAt) })
}

/** The same, with the time so far while a command runs. */
export const WaitState = ({ wait }: { wait: Wait }) => <>{waitText(wait)}{wait.state === "running" && wait.until == null ? <>{" "}<Elapsed since={wait.startedAt} /></> : null}</>

const WORDS = "flex min-h-(--control-h-xs) min-w-0 items-center gap-2 rounded-control px-1.5 text-fg-secondary"
/** One line across a phone: the words give way, the button stands at the right. */
const PHONE_WORDS = "phone:flex-1 phone:px-0"

export function WaitRow({ wait }: { wait: Wait }) {
  const { waitOpen, stopping, actions } = useChatCtx()
  const running = wait.state === "running"
  const timed = wait.until != null // an older server has no such field: a command
  const Icon = timed ? Clock : Terminal
  const words = (
    <>
      <Icon size={16} className="flex-none text-fg-muted" aria-hidden />
      <span className="flex min-w-0 flex-wrap gap-x-2 text-left phone:flex-nowrap">
        <span className="max-w-full truncate">{wait.why}</span>{" "}
        <span className="text-fg-dim tabular-nums phone:flex-none"><WaitState wait={wait} /></span>
      </span>
    </>
  )
  return (
    <div data-work={wait.id} className={cx("relative ml-3.5 flex min-h-(--control-h-xs) w-fit max-w-[min(100%-var(--spacing)*3.5,var(--spacing)*205)] items-center gap-2 pl-5.5 text-small", "before:absolute before:-top-2.5 before:left-1.5 before:h-[calc(50%+var(--spacing)*2.5)] before:w-2.5 before:rounded-bl-item before:border-b before:border-l before:border-border before:content-['']", "phone:ml-0 phone:w-full phone:max-w-full phone:pl-0 phone:before:hidden")}>
      {timed ? <div className={cx(WORDS, PHONE_WORDS)}>{words}</div> : (
        <button type="button" className={cx(BARE, WORDS, PHONE_WORDS, "hover:bg-hover aria-expanded:bg-hover")} aria-expanded={waitOpen === wait.id} onClick={() => actions.openWait(wait.id)}>{words}</button>
      )}
      {running ? <Button variant="ghost" size="xs" isDisabled={stopping.has(wait.id)} aria-label={m(timed ? "waitCancelNamed" : "waitStopNamed", { name: wait.why })} onPress={() => actions.stopWait(wait.id)}>{m(timed ? "waitCancel" : "waitStop")}</Button> : null}
    </div>
  )
}
