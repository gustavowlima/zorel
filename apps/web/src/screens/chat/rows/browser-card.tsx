// The browser an agent used in a turn, as a small window: who is in it, the page's address, a picture of the page with the
// agent's cursor on it, and what it does there. That last line opens to everything it did, one action a line. A press on
// the page opens that browser to watch; Take over opens it in the person's control.
// The picture is the browser as it is now, so only the newest reply that used it shows one: it moves while the agent works
// and stays as last seen once the page closes. An older reply keeps one line, the page it was on.
import { browserActions, browserUse, type BrowserAct } from "@zorel/client"
import { type MessageKey, t } from "@zorel/i18n"
import { ChevronRight, Globe } from "@zorel/icons"
import { AgentFace, Button, Collapse, cx } from "@zorel/ui"
import { useEffect, useId, useState } from "react"
import { platform } from "../../../platform"
import { AgentCursor } from "../../browser/agent-cursor"
import { toneOf, useChatCtx } from "../chat-context"
import { m } from "../messages"
import { agentName, modelName } from "../model/labels"
import { BARE } from "./parts"
import { StepRow, stateOf } from "./steps"

const PICTURE_MS = 2_000

/** The server's name for an agent's browser profile (browser.ts profileOf). */
export function ownerOf(agentId: string | null | undefined): string {
  const id = (agentId ?? "assistant").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 64)
  return id || "assistant"
}

/** A browser as the server answers it (BrowserPicture in browser.ts). */
interface Seen {
  picture: string
  url?: string
  act?: BrowserAct
}
/** The last sight of each browser, by its route: one per agent and chat. */
const seen = new Map<string, Seen>()

/** The browser's page now: read once, and again every few seconds while `live`; undefined when it has none to show. */
function useSight(path: string | undefined, live: boolean): Seen | undefined {
  const [, redraw] = useState(0)
  useEffect(() => {
    if (!path) return
    let on = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const read = async () => {
      // No page, or one hidden while a password is typed, answers with no bytes: the last one seen stays.
      const raw = document.hidden ? undefined : await platform.call<ArrayBuffer | number[]>("engine_download", { path }).catch(() => undefined)
      const bytes = new Uint8Array(raw ?? [])
      if (bytes.length > 0) {
        seen.set(path, JSON.parse(new TextDecoder().decode(bytes)) as Seen)
        if (on) redraw((n) => n + 1)
      }
      if (on && live) timer = setTimeout(read, PICTURE_MS)
    }
    void read()
    return () => {
      on = false
      clearTimeout(timer)
    }
  }, [path, live])
  return path ? seen.get(path) : undefined
}

const ON = { click: "didClick", type: "didType", hover: "didHover" } as const
const didWords = ({ did, about }: { did: string; about: string }) =>
  about && did in ON ? m(ON[did as keyof typeof ON], { about }) : t(`browser.card.did.${did}` as MessageKey) + (about ? ` “${about}”` : "")

export function BrowserCard({ agentId, model, steps, messageId }: { agentId: string | null; model?: string | null | undefined; steps: Parameters<typeof browserActions>[0] & Parameters<typeof browserUse>[0]; /** The saved reply it is in; none: the reply being written. */ messageId?: string }) {
  const ctx = useChatCtx()
  const listId = useId()
  const used = browserUse(steps)
  const owner = ownerOf(agentId)
  const live = messageId === undefined
  const newest = live || (!!used && ctx.chat.messages.findLast((x) => x.agentId === agentId && browserUse(x.steps))?.id === messageId)
  const sight = useSight(used && newest ? `/api/browser/picture?chat=${encodeURIComponent(ctx.chatId)}&owner=${encodeURIComponent(owner)}` : undefined, live)
  if (!used || (live && !used.host && !sight)) return null // still opening its first page
  const name = agentName(ctx.agents, agentId)
  const browser = t("browser.card.title", { name })
  const title = used.title ?? used.host ?? browser
  const watch = <button type="button" className={cx(BARE, "absolute inset-0")} aria-label={`${t("common.open")}: ${title}`} onClick={() => ctx.actions.openBrowser(owner, false)} />
  const box = "min-w-0 overflow-hidden rounded-card border border-border bg-surface"
  if (!sight)
    return (
      <section className={cx(box, "relative flex min-h-13 w-fit max-w-full items-center gap-2.5 py-2 pr-4.5 pl-3.5 transition-colors duration-(--dur-fast) hover:bg-hover")} aria-label={`${browser}: ${title}`}>
        <Globe size={16} className="flex-none text-fg-muted" aria-hidden />
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-body-sm leading-5 font-medium text-fg">{title}</span>
          {used.title && used.host && <span className="truncate text-small leading-small text-fg-muted">{used.host}</span>}
        </span>
        {watch}
      </section>
    )
  const tone = toneOf(ctx.agents, agentId)
  const done = browserActions(steps)
  // While it works the cursor and the words come with the picture: a call of many steps is seen step by step.
  const act = live && sight.act?.agentId === agentId ? sight.act : undefined
  const now = act && !act.done ? browserActions([{ tool: act.tool, result: "", status: "running" }])[0] : undefined
  const actions = now ? [...done.filter((one) => one.status !== "running"), { ...now, about: act?.target ?? "" }] : done
  const last = actions.at(-1)
  const address = sight.url?.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "") || used.host
  const listKey = `${messageId ?? "live"}-${owner}-browser`
  const open = ctx.open.has(listKey)
  return (
    <section className={cx(box, "flex w-full max-w-110 flex-col")} aria-label={`${browser}: ${title}`}>
      <div className="flex min-h-12 items-center gap-2.5 px-3.5">
        <AgentFace name={name} color={tone.color} position={tone.position} size={24} working={live} />
        <span className="flex-none text-body-sm leading-5 font-medium text-fg">{name}</span>
        {model ? <span className="min-w-0 truncate text-small text-fg-muted">{modelName(model, ctx.models)}</span> : null}
        <span className={cx("ml-auto flex-none pl-2 text-small", live ? "text-success" : "text-fg-muted")}>{live ? m("part_working") : m("browserDone")}</span>
      </div>
      <div className="group/page relative">
        <div className="flex h-9 items-center gap-2 border-y border-border bg-canvas px-3.5 text-small text-fg-muted">
          <Globe size={14} className="flex-none" aria-hidden />
          <span className="truncate transition-colors duration-(--dur-fast) group-hover/page:text-fg">{address}</span>
        </div>
        <div className="relative aspect-16/10 overflow-hidden">
          <img src={`data:image/jpeg;base64,${sight.picture}`} alt={t("browser.card.picture")} className="absolute inset-0 size-full object-cover object-left-top" />
          {act?.x !== undefined && act.y !== undefined ? (
            <AgentCursor name={name} color={tone.color} position={tone.position} x={act.x} y={act.y} />
          ) : null}
        </div>
        {watch}
      </div>
      <div className="flex min-h-13 items-center gap-2 border-t border-border pr-2.5 pl-1.5">
        <button type="button" className={cx(BARE, "group/did flex min-h-9 min-w-0 flex-1 items-center gap-2 rounded-control px-2 text-body-sm leading-5 text-fg hover:bg-hover touch:min-h-11")} aria-expanded={open} aria-controls={listId} onClick={() => ctx.actions.toggle(listKey)}>
          <span className="min-w-0 truncate">{last ? didWords(last) : title}</span>
          <ChevronRight size={16} aria-hidden className="flex-none text-fg-dim transition-[rotate] duration-(--dur-fast) group-aria-expanded/did:rotate-90 motion-reduce:transition-none" />
        </button>
        <span className="flex-none text-small text-fg-muted tabular-nums">{m(actions.length === 1 ? "browserOne" : "browserMany", { count: actions.length })}</span>
        <Button size="sm" onPress={() => ctx.actions.openBrowser(owner, true)}>{m("takeOver")}</Button>
      </div>
      <Collapse open={open}>
        <ol id={listId} className="m-0 max-h-72 list-none overflow-y-auto border-t border-border py-2 pr-3.5 pl-11.5 [&_[data-state]]:bg-surface">
          {actions.map((one, n) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: actions only ever join at the end, and have no id of their own.
            <StepRow key={n} stepKey={`${listKey}-${n}`} name={{ words: didWords(one), about: "" }} state={stateOf(one.status, "")} />
          ))}
        </ol>
      </Collapse>
    </section>
  )
}
