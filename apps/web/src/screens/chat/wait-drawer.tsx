// What a command an agent left running is printing (spec 063), beside the chat: whose it is, how it stands and Stop, the
// command, and its output, live. It stays at the end while the person is there; scrolled up, it waits for them.
import { t } from "@zorel/i18n"
import { ChevronLeft } from "@zorel/icons"
import { AgentFace, Button, Drawer, IconButton, cx } from "@zorel/ui"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import { toneOf } from "./chat-context"
import { m } from "./messages"
import { MONO } from "./rows/parts"
import { WaitState } from "./rows/wait-row"
import type { Agent, Wait } from "./types"

const EVERY_MS = 2000
/** How near the end counts as being there. */
const END_PX = 24

type Output = Awaited<ReturnType<typeof engine.tasks.waitOutput>>

/** What it printed so far: read every two seconds while it runs, and once more when it ends. */
function useOutput(wait: Wait | undefined): { said: Output | undefined; failed: boolean } {
  const [said, setSaid] = useState<Output>()
  const [failed, setFailed] = useState(false)
  const size = useRef<number>(undefined)
  const running = wait?.state === "running"
  useEffect(() => {
    if (!wait) return
    let over = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const read = async () => {
      try {
        const next = await engine.tasks.waitOutput(wait.chatId, wait.id, size.current)
        if (over) return
        size.current = next.size
        if (next.text !== null) setSaid(next)
        setFailed(false)
      } catch (error) {
        if (over) return
        console.warn("command output", error)
        setFailed(true)
      }
      if (running) timer = setTimeout(read, EVERY_MS)
    }
    void read()
    return () => {
      over = true
      clearTimeout(timer)
    }
  }, [wait?.chatId, wait?.id, running])
  return { said, failed }
}

interface WaitDrawerProps {
  chatId: string
  /** The command's id. */
  id: string
  agents: ReadonlyArray<Agent>
  /** Opened from inside a task's drawer: the way back to it. */
  onBack?: () => void
  onClose: () => void
  className?: string
}

export function WaitDrawer({ chatId, id, agents, onBack, onClose, className }: WaitDrawerProps) {
  const { state } = useResource(() => engine.tasks.waits(chatId), ["tasks"], `waits:${chatId}`)
  const wait = state.kind === "ready" ? state.data.find((w) => w.id === id) : undefined
  const { said, failed } = useOutput(wait)
  const [stopping, setStopping] = useState(false)
  const [away, setAway] = useState(false)
  const out = useRef<HTMLElement>(null)
  const toEnd = () => {
    if (out.current) out.current.scrollTop = out.current.scrollHeight
  }
  useLayoutEffect(() => {
    if (!away) toEnd()
  }, [said])

  const tone = toneOf(agents, wait?.agentId)
  const running = wait?.state === "running"
  const stop = () => {
    setStopping(true)
    engine.tasks.stopWait(chatId, id).catch((error: unknown) => console.error("stop a command", error)).finally(() => setStopping(false))
  }
  const note = failed && !said ? m("waitUnread") : !said ? "" : !said.kept ? m("waitGone") : said.text?.trim() ? "" : m(running ? "waitSilent" : "waitNothing")
  return (
    <Drawer
      title={<span className="line-clamp-2 wrap-anywhere">{wait?.why ?? ""}</span>}
      lead={onBack ? <IconButton icon={ChevronLeft} label={m("waitBack")} onPress={onBack} /> : undefined}
      label={m("waitPanel", { name: wait?.why ?? "" })}
      closeLabel={t("common.close")}
      resizeLabel={m("waitResize")}
      onClose={onClose}
      width={480}
      min={360}
      max={720}
      className={cx("max-w-full bg-canvas", className)}
    >
      {wait ? (
        <div className="flex h-full min-h-0 flex-col">
          <div className="flex flex-none flex-col gap-3 border-b border-border p-4">
            <div className="flex min-h-(--control-h-sm) items-center gap-2.5 text-body-sm text-fg-secondary">
              <AgentFace {...tone} size={18} working={running} />
              <span className="min-w-0 flex-1 truncate">{tone.name}</span>
              <span className="flex-none text-small text-fg-muted tabular-nums first-letter:uppercase"><WaitState wait={wait} /></span>
              {running ? <Button size="sm" isDisabled={stopping} aria-label={m("waitStopNamed", { name: wait.why })} onPress={stop}>{m("waitStop")}</Button> : null}
            </div>
            <pre className={cx("m-0 max-h-20 overflow-y-auto text-small leading-small whitespace-pre-wrap wrap-anywhere text-fg-muted", MONO)}>{wait.command}</pre>
          </div>
          <div className="relative min-h-0 flex-1">
            {note ? <p className="m-0 p-4 text-small text-fg-muted">{note}</p> : (
              <section
                ref={out}
                // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must take focus so the keyboard can scroll it (WCAG 2.1.1).
                tabIndex={0}
                aria-label={m("waitOutput")}
                className={cx("m-0 h-full overflow-y-auto px-4 pt-3 pb-4 text-small leading-small whitespace-pre-wrap wrap-anywhere text-fg-secondary", MONO)}
                onScroll={({ currentTarget: el }) => setAway(el.scrollHeight - el.scrollTop - el.clientHeight > END_PX)}
              >
                {said?.cut ? <span className="mb-2 block font-sans text-fg-dim">{m("waitCutStart")}</span> : null}
                {said?.text}
              </section>
            )}
            {away ? <Button size="sm" className="absolute right-4 bottom-4 bg-raised" onPress={toEnd}>{m("waitToEnd")}</Button> : null}
          </div>
        </div>
      ) : null}
    </Drawer>
  )
}
