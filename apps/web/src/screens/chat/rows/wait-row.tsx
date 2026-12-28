// A command an agent left running (spec 063), as one quiet line under the reply that left it: what it is, for how long, and
// Stop. Ended, it says how. A press shows the command itself.
import { Terminal } from "@zorel/icons"
import { Button, Collapse, cx } from "@zorel/ui"
import { useChatCtx } from "../chat-context"
import { m } from "../messages"
import type { Wait } from "../types"
import { BARE, CodeBox } from "./parts"
import { Elapsed, spent } from "./work-card"

/** How it stands, in words. Running: with the time so far, beside it. */
export function waitText(wait: Pick<Wait, "state" | "exitCode" | "startedAt" | "endedAt">): string {
  if (wait.state === "running") return m("waitRunning")
  if (wait.state !== "ended") return m(`wait_${wait.state}`)
  if (wait.exitCode === null) return m("waitNoRun")
  return m(wait.exitCode === 0 ? "waitEnded" : "waitFailed", { time: spent((wait.endedAt ?? wait.startedAt) - wait.startedAt) })
}

export function WaitRow({ wait }: { wait: Wait }) {
  const { open, stopping, actions } = useChatCtx()
  const key = `wait-${wait.id}`
  const shown = open.has(key)
  const running = wait.state === "running"
  return (
    <div className="ml-3.5 flex max-w-205 flex-col gap-1.5">
      <div className={cx("relative flex min-h-(--control-h-xs) w-fit max-w-full items-center gap-2 pl-5.5 text-small", "before:absolute before:-top-2.5 before:left-1.5 before:h-[calc(50%+var(--spacing)*2.5)] before:w-2.5 before:rounded-bl-item before:border-b before:border-l before:border-border before:content-['']")}>
        <button type="button" className={cx(BARE, "flex min-h-(--control-h-xs) min-w-0 items-center gap-2 rounded-control pr-1.5 text-fg-secondary hover:bg-hover")} aria-expanded={shown} onClick={() => actions.toggle(key)}>
          <Terminal size={16} className="flex-none text-fg-muted" aria-hidden />
          <span className="flex min-w-0 flex-wrap gap-x-2 text-left">
            <span className="max-w-full truncate">{wait.why}</span>{" "}
            <span className="text-fg-dim tabular-nums">{waitText(wait)}{running ? <>{" "}<Elapsed since={wait.startedAt} /></> : null}</span>
          </span>
        </button>
        {running ? <Button variant="ghost" size="xs" isDisabled={stopping.has(wait.id)} aria-label={m("waitStopNamed", { name: wait.why })} onPress={() => actions.stopWait(wait.id)}>{m("waitStop")}</Button> : null}
      </div>
      <Collapse open={shown}><div className="pl-5.5"><CodeBox text={wait.command} /></div></Collapse>
    </div>
  )
}
