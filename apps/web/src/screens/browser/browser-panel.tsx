// The chat's browser (apps/desktop/src/screens/browser.rs; the web's BrowserPanel): a real browser on the engine
// (Playwright), seen here as the active tab's frames (JPEG) and driven from here. With several browsers in the chat (one
// per agent, and yours) they first show as cards with a picture each (every 4 s); opening one shows it live with its own
// tabs. The toolbar: back, forward, reload, the address (Enter goes), full screen, and "⋯" back to the cards. The page takes clicks, the wheel, keys and pastes;
// doing so takes the browser from the agents, and "Hand back" returns it. Under it: who holds it, what an agent is doing
// now (for 3 s after its last action) and who holds it, a password being typed (the page hides).
import { t, type MessageKey } from "@zorel/i18n"
import { AgentFace, Button, EmptyState, IconButton, Menu, Pill, Spinner, cx, fullWindowStyles } from "@zorel/ui"
import { ArrowLeft, ArrowRight, Globe, Maximize, Cursor, Collapse, More, Plus, RotateRight, Close } from "@zorel/icons"
import { useEffect, useMemo, useRef, useState } from "react"
import { TabChip, TabLabel, TabStrip } from "../chat/panels/ui"
import { BrowserConnection } from "./browser-connection"
import { agentOf, doingKey, isYours, keyFrame } from "./keys"
import { TakeOver } from "./take-over"
import { m as text } from "./messages"

const IDLE_MS = 3000
const PREVIEW_MS = 4000
/** A press that moves this far is a drag, not a click; its moves go out at most this often. */
const DRAG_PX = 4
const DRAG_MS = 30
const YOU = "you"

const BLANK = "about:blank"
/** What asks for a page: with no tab yet, each starts the browser, which can take a while (its first use may download one). */
const OPENS = new Set(["nav", "open", "newtab"])
/** Past this, starting is slow enough to say why. */
const SLOW_START_MS = 4000
/** What a tab is called: a page not opened yet has no title, only the browser's own address for it. */
const tabName = (tab: Tab | undefined) => [tab?.title, tab?.url].find((name) => name && name !== BLANK) ?? t("browser.newTab")

const PANEL = "flex min-h-0 flex-1 flex-col"
/** Full window: the tabs keep their distance from the top edge. */
const FULL = cx(fullWindowStyles, "bg-canvas pt-3")
const MUTED = "m-0 text-small text-fg-muted"
const PICTURE = "aspect-[16/10] w-full rounded-tag bg-code"
/** The row of tabs and the toolbar share the panel's own side padding. */
const BAR = "flex flex-none items-center gap-1 px-3"
const TOOL = "touch:size-11"

interface Tab {
  id: string
  title: string
  url: string
  active: boolean
  owner: string
  canGoBack: boolean
  canGoForward: boolean
  loading: boolean
}
interface Act {
  agentId: string | null
  tool: string
  target?: string
  x?: number
  y?: number
  done: boolean
}

interface BrowserPanelProps {
  chatId: string
  /** An agent's name by id (null: the assistant). */
  agentName: (id: string | null) => string
  agentColor?: (id: string | null) => { name: string; color?: string | null; position: number }
  /** Open a page in a new tab without taking the browser from the agents (a server, a Run); `seq` makes each ask new. */
  open?: { url: string; seq: number } | null
  /** An agent's browser asked for from a reply's card, full screen; `take`: with the control in the person's hands. */
  focus?: { owner: string; full: boolean; take?: boolean; seq: number } | null
  /** The full screen was left (the chat closes a panel it opened only for the card). */
  onFullExit?: () => void
  /** Uses the owner's isolated Google sign-in socket in place of a chat browser. */
  meetingAccount?: {
    expanded: boolean
    onExpand: () => void
    saveLabel: string
    savingLabel: string
    errorText: (reason: string, missing?: { programs: string; command?: string }) => string
    onSaved: (verified: boolean) => void
    onRejected: () => void
  }
}

export function BrowserPanel({ chatId, agentName, agentColor, open, focus, onFullExit, meetingAccount }: BrowserPanelProps) {
  const signingIn = !!meetingAccount
  const accountEvents = useRef(meetingAccount)
  accountEvents.current = meetingAccount
  const [savingAccount, setSavingAccount] = useState(false)
  const connection = useRef<BrowserConnection | null>(null)
  const [tabs, setTabs] = useState<Tab[]>([])
  const [held, setHeld] = useState(false)
  const [yours, setYours] = useState(true)
  const [masked, setMasked] = useState(false)
  const [mayControl, setMayControl] = useState(true)
  const [frame, setFrame] = useState<string | null>(null)
  const [previews, setPreviews] = useState<Record<string, string>>({})
  const [act, setAct] = useState<Act | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cards, setCards] = useState(true)
  const [address, setAddress] = useState("")
  const [full, setFull] = useState(false)
  const [want, setWant] = useState<{ owner: string; take?: boolean } | null>(null)
  const [starting, setStarting] = useState<"now" | "slow" | null>(null)
  const typing = useRef(false)
  const page = useRef<HTMLDivElement>(null)
  const press = useRef<{ x: number; y: number; sent: number } | null>(null)
  const dragged = useRef(false) // the click the window makes after a drag isn't one
  const latest = useRef({ tabs, mayControl, cards })
  latest.current = { tabs, mayControl, cards }

  const send = (frame: { t: string } & Record<string, unknown>) => {
    setError(null)
    // A watch-only person only looks: they may switch a view and ask for previews.
    if (!latest.current.mayControl && frame.t !== "view" && frame.t !== "previews") return
    if (OPENS.has(frame.t) && latest.current.tabs.length === 0) setStarting((now) => now ?? "now")
    connection.current?.send(frame)
  }

  useEffect(() => {
    let idle: ReturnType<typeof setTimeout> | undefined
    let shown: string | null = null
    const connect = () => new BrowserConnection(signingIn ? null : chatId, {
      onFrame: (jpeg) => {
        const next = URL.createObjectURL(new Blob([jpeg as BlobPart], { type: "image/jpeg" }))
        setFrame(next)
        if (shown) URL.revokeObjectURL(shown)
        shown = next
      },
      onClosed: () => {
        setSavingAccount(false)
        setStarting(null)
        setFrame(null)
        setTabs([])
        setError((current) => current ?? accountEvents.current?.errorText("closed") ?? t("browser.empty"))
      },
      onMessage: (m) => {
        if (m.t === "meeting_account_saved" && accountEvents.current) {
          accountEvents.current.onSaved(m.verified !== false)
        } else if (m.t === "meeting_account_error" && accountEvents.current) {
          setSavingAccount(false)
          if (m.reason === "sign_in_browser_rejected") accountEvents.current.onRejected()
          else setError(accountEvents.current.errorText(String(m.reason),
            typeof m.missing === "string" ? { programs: m.missing, command: typeof m.command === "string" ? m.command : undefined } : undefined))
        } else if (m.t === "state") {
          const list = (m.tabs as Tab[]) ?? []
          setTabs(list)
          if (list.length) setStarting(null)
          else setFrame(null) // the last tab's picture goes with it
          setHeld(m.userControl === true)
          setYours(m.yours !== false)
          setMasked(m.masked === true)
          setMayControl(m.mayControl !== false)
          const url = list.find((tab) => tab.active)?.url ?? ""
          if (!typing.current) setAddress(url === BLANK ? "" : url)
        } else if (m.t === "previews") {
          setPreviews((old) => ({ ...old, ...Object.fromEntries(Object.entries((m.previews as Record<string, string>) ?? {}).map(([owner, b64]) => [owner, `data:image/jpeg;base64,${b64}`])) }))
        } else if (m.t === "error") {
          setStarting(null)
          setError(typeof m.message === "string" ? m.message : null)
        } else if (m.t === "act") {
          const next: Act = { agentId: (m.agentId as string | null) ?? null, tool: String(m.tool ?? ""), target: m.target as string | undefined, x: m.x as number | undefined, y: m.y as number | undefined, done: m.done === true }
          setAct(next)
          clearTimeout(idle)
          // The act line fades a moment after its last action.
          if (next.done) idle = setTimeout(() => setAct((current) => (current === next ? null : current)), IDLE_MS)
        }
      }
    })
    // A login holds an exclusive browser. Defer opening until this mount survives StrictMode's setup/cleanup cycle.
    const timer = signingIn ? setTimeout(() => { connection.current = connect() }, 0) : undefined
    if (!signingIn) connection.current = connect()
    // The cards' pictures, every few seconds while they show.
    const previewTimer = setInterval(() => {
      const { tabs: all, cards: showing } = latest.current
      if (showing && new Set(all.map((tab) => tab.owner)).size > 1) connection.current?.send({ t: "previews" })
    }, PREVIEW_MS)
    return () => {
      clearInterval(previewTimer)
      clearTimeout(idle)
      clearTimeout(timer)
      connection.current?.close()
      connection.current = null
      if (shown) URL.revokeObjectURL(shown)
    }
  }, [chatId, signingIn])

  useEffect(() => {
    if (starting !== "now") return
    const timer = setTimeout(() => setStarting("slow"), SLOW_START_MS)
    return () => clearTimeout(timer)
  }, [starting])

  const owners = useMemo(() => [...new Set(tabs.map((tab) => tab.owner))], [tabs])
  const showingCards = cards && owners.length > 1
  const shownOwner = tabs.find((tab) => tab.active)?.owner ?? owners[0] ?? YOU
  const own = tabs.filter((tab) => tab.owner === shownOwner)
  const activeTab = tabs.find((tab) => tab.active)
  const ownerLabel = (owner: string) => (isYours(owner) ? t("browser.yours") : agentName(agentOf(owner) === "assistant" ? null : agentOf(owner)))

  const openOwner = (owner: string, take = false) => {
    const mine = tabs.filter((tab) => tab.owner === owner)
    const tab = mine.find((each) => each.active) ?? mine.at(-1)
    if (tab && !tab.active) send({ t: "view", id: tab.id })
    if (tab && take) send({ t: "take" })
    setCards(false)
  }
  const lastOpen = useRef(0)
  useEffect(() => {
    if (!open || open.seq === lastOpen.current) return
    lastOpen.current = open.seq
    send({ t: "open", url: open.url })
    setCards(false)
  }, [open])
  const lastFocus = useRef(0)
  useEffect(() => {
    if (!focus || focus.seq === lastFocus.current) return
    lastFocus.current = focus.seq
    setFull(focus.full)
    if (tabs.some((tab) => tab.owner === focus.owner)) openOwner(focus.owner, focus.take)
    else setWant(focus)
  }, [focus])
  useEffect(() => {
    if (want && tabs.some((tab) => tab.owner === want.owner)) {
      openOwner(want.owner, want.take)
      setWant(null)
    }
  }, [tabs, want])
  const leaveFull = () => {
    if (!full) return
    setFull(false)
    onFullExit?.()
  }
  const at = (event: { clientX: number; clientY: number }): { x: number; y: number } => {
    const box = page.current?.getBoundingClientRect()
    if (!box) return { x: 0, y: 0 }
    const clamp = (n: number) => Math.min(Math.max(n, 0), 1)
    return { x: clamp((event.clientX - box.left) / Math.max(box.width, 1)), y: clamp((event.clientY - box.top) / Math.max(box.height, 1)) }
  }
  const endPress = (event: { clientX: number; clientY: number }) => {
    if (press.current && dragged.current) send({ t: "drag", do: "up", ...at(event) })
    press.current = null
  }
  const newTab = () => send(isYours(shownOwner) ? { t: "newtab" } : { t: "newtab", owner: shownOwner })

  // ---------- cards ----------
  if (showingCards) {
    return (
      <div className={cx(PANEL, full && FULL)} data-tauri-drag-region={full || undefined}>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] content-start gap-3 overflow-y-auto px-4 pb-4">
          <p className={cx(MUTED, "col-span-full")}>{t("browser.cardsHint")}</p>
          {owners.map((owner) => {
            const mine = tabs.filter((tab) => tab.owner === owner)
            const title = tabName(mine.find((tab) => tab.active) ?? mine.at(-1))
            const who = isYours(owner) ? null : agentOf(owner) === "assistant" ? null : agentOf(owner)
            const look = agentColor?.(who)
            return (
              <button key={owner} type="button" className="flex min-w-0 flex-col gap-2 rounded-card border-0 bg-transparent p-3 text-left text-fg [font:inherit] hover:bg-hover active:bg-select" onClick={() => openOwner(owner)} aria-label={`${ownerLabel(owner)}: ${title}`}>
                <span className="flex items-center gap-2">
                  {!isYours(owner) && <AgentFace name={look?.name} color={look?.color} position={look?.position ?? 0} size={20} />}
                  <strong className="min-w-0 flex-1 truncate font-semibold">{ownerLabel(owner)}</strong>
                  <span className={MUTED}>{t("browser.tabCount", { count: mine.length })}</span>
                </span>
                {previews[owner] ? <img src={previews[owner]} alt={t("browser.card.picture")} className={cx(PICTURE, "object-cover")} /> : <span className={cx(PICTURE, "flex items-center justify-center text-fg-dim")}><Globe size={20} aria-hidden /></span>}
                <span className={cx(MUTED, "truncate")}>{title}</span>
              </button>
            )
          })}
        </div>
      </div>
    )
  }

  // ---------- one browser, live ----------
  // A blank tab is drawn as the empty state too: its picture is only a white box.
  const noPage = own.length === 0 || activeTab?.url === BLANK
  const opening = starting !== null || (noPage && activeTab?.loading === true)
  const doing = act ? t(doingKey(act.tool) as MessageKey, { name: agentName(act.agentId) }) + (act.target ? ` “${act.target}”` : "") : null
  // Under the page: at the left who is there and what they do, at the right who else has the control. The person's own is on the page (a blue edge) and in the bar.
  const doer = act && agentColor?.(act.agentId)
  const activity = act ? (
    <>
      {act.done ? <AgentFace name={doer?.name} color={doer?.color} position={doer?.position ?? 0} size={24} /> : <span className="zr-spinner" role="status" aria-label={t("common.loading")} />}
      <span className="min-w-0 truncate text-body text-fg">{doing}</span>
    </>
  ) : null
  const inHand = held && yours
  const control = held && !yours ? text("otherHolds") : !mayControl ? text("watchOnly") : null

  const expanded = meetingAccount?.expanded ?? full
  const expand = meetingAccount?.onExpand ?? (() => (full ? leaveFull() : setFull(true)))
  const expandButton = (
    <IconButton className={TOOL} icon={expanded ? Collapse : Maximize} size="sm" label={expanded ? t("browser.exitFullScreen") : t("browser.fullScreen")} onPress={expand} />
  )

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: only catches Escape bubbling up from the controls inside to leave full screen; it is not a control itself.
    <div className={cx(PANEL, full && FULL, signingIn && "overflow-hidden rounded-block border border-border")} data-tauri-drag-region={full || undefined} onKeyDown={(e) => e.key === "Escape" && full && !(e.target as HTMLElement).closest("[role=application]") && leaveFull()}>
      {/* No page yet: the address is the one way in, so there is no row of tabs to show. */}
      {!signingIn && own.length > 0 && (
        <div className={cx(BAR, "pb-1")}>
          <TabStrip label={t("browser.title")} active={activeTab?.id}>
            {own.map((tab) => (
              <TabChip key={tab.id} selected={tab.active}>
                <TabLabel type="button" role="tab" aria-selected={tab.active} onClick={() => send({ t: "tab", id: tab.id })}>
                  <span className="min-w-0 truncate">{tabName(tab)}</span>
                </TabLabel>
                <IconButton className="size-(--control-h-xs) touch:size-11" icon={Close} label={t("browser.closeTab")} onPress={() => send({ t: "close", id: tab.id })} />
              </TabChip>
            ))}
            <IconButton className={TOOL} icon={Plus} size="sm" label={t("browser.newTab")} onPress={newTab} />
          </TabStrip>
        </div>
      )}
      {signingIn ? (
        <div className={cx(BAR, "min-h-11 border-b border-border py-1")}>
          <div className="flex min-w-0 flex-1 items-center gap-2 text-small text-fg-secondary">
            <Globe size={16} aria-hidden className="shrink-0" />
            <span className="truncate">Google</span>
          </div>
          {expandButton}
        </div>
      ) : <div className={cx(BAR, "pb-2")}>
        <IconButton className={TOOL} icon={ArrowLeft} size="sm" label={t("browser.back")} isDisabled={!activeTab?.canGoBack} onPress={() => send({ t: "back" })} />
        <IconButton className={TOOL} icon={ArrowRight} size="sm" label={t("browser.forward")} isDisabled={!activeTab?.canGoForward} onPress={() => send({ t: "forward" })} />
        <IconButton className={TOOL} icon={RotateRight} size="sm" label={t("browser.reload")} isDisabled={noPage} onPress={() => send({ t: "reload" })} />
        <input
          className="mx-1 h-(--control-h) min-w-0 flex-1 rounded-control border-0 bg-canvas px-3 text-small text-ellipsis text-fg outline-none [font-family:inherit] placeholder:text-fg-muted hover:bg-field focus:bg-field phone:text-body-lg touch:h-11"
          inputMode="url"
          enterKeyHint="go"
          aria-label={t("browser.address")}
          placeholder={t("browser.addressHint")}
          value={address}
          onFocus={() => (typing.current = true)}
          onBlur={() => (typing.current = false)}
          onChange={(e) => setAddress(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && address.trim() !== "" && send({ t: "nav", url: address.trim() })}
        />
        {inHand && own.length > 0 && <Button size="sm" className="mx-1 flex-none touch:h-11" onPress={() => send({ t: "release" })}>{t("browser.handBack")}</Button>}
        {expandButton}
        {owners.length > 1 && (
          <Menu trigger={<IconButton className={TOOL} icon={More} label={t("common.more")} />} items={[{ id: "all", label: t("browser.allBrowsers"), icon: Globe }]} onAction={() => setCards(true)} />
        )}
      </div>}
      <div className={cx("flex min-h-0 justify-center",
        signingIn || opening || noPage ? "flex-1" : "flex-[0_1_auto]",
        signingIn ? "items-center overflow-hidden [container-type:size]" : "overflow-auto px-3 pb-1",
        signingIn && (frame ? "bg-[#fff]" : "bg-surface"))}>
        {signingIn && !frame ? (
          <div className="grid h-full w-full place-items-center">
            {!error && <Spinner label={t("common.loading")} />}
          </div>
        ) : opening ? (
          <div className="m-auto flex max-w-80 flex-col items-center gap-3 text-center" role="status">
            <Spinner label={t("common.loading")} />
            <p className="m-0 text-body font-semibold">{text("opening")}</p>
            {starting === "slow" && <p className={MUTED}>{text("openingSlow")}</p>}
          </div>
        ) : noPage ? (
          <EmptyState scene="browser" compact className="m-auto" title={t("browser.empty")} hint={t("browser.emptyHint")} />
        ) : (
          <div className={cx("relative", signingIn ? "w-[min(100%,160cqh)]" : "w-full self-start")}>
          <div
            ref={page}
            className={cx("relative aspect-[16/10] w-full cursor-default touch-pan-y touch-pinch-zoom overflow-hidden bg-code outline-none", !signingIn && "rounded-card")}
            // biome-ignore lint/a11y/noNoninteractiveTabindex: role="application" makes the page a focus target that forwards keys, clicks and wheel to the remote browser.
            tabIndex={0}
            role="application"
            aria-label={t("browser.page", { title: activeTab?.title ?? "" })}
            onPointerDown={(e) => {
              e.currentTarget.focus()
              dragged.current = false
              if (e.button !== 0 || !e.isPrimary) return
              e.currentTarget.setPointerCapture(e.pointerId)
              press.current = { x: e.clientX, y: e.clientY, sent: 0 }
            }}
            // A finger drags sideways only: up and down it scrolls the panel (touch-action).
            onPointerMove={(e) => {
              const from = press.current
              if (!from || (!dragged.current && Math.hypot(e.clientX - from.x, e.clientY - from.y) < DRAG_PX)) return
              if (!dragged.current) send({ t: "drag", do: "down", ...at({ clientX: from.x, clientY: from.y }) })
              dragged.current = true
              if (e.timeStamp - from.sent < DRAG_MS) return
              from.sent = e.timeStamp
              send({ t: "drag", do: "move", ...at(e) })
            }}
            onPointerUp={endPress}
            onPointerCancel={endPress}
            onClick={(e) => {
              if (!dragged.current) send({ t: "click", ...at(e), button: "left", clicks: e.detail === 2 ? 2 : 1 })
            }}
            onContextMenu={(e) => {
              e.preventDefault()
              send({ t: "click", ...at(e), button: "right", clicks: 1 })
            }}
            onWheel={(e) => send({ t: "wheel", ...at(e), dx: e.deltaX, dy: e.deltaY })}
            onPaste={(e) => {
              e.preventDefault()
              send({ t: "text", text: e.clipboardData.getData("text").slice(0, 10_000) })
            }}
            onKeyDown={(e) => {
              if (e.key.toLowerCase() === "v" && (e.metaKey || e.ctrlKey)) return // the paste event carries the text
              const frame = keyFrame(e)
              if (!frame) return
              e.preventDefault()
              e.stopPropagation()
              send(frame)
            }}
          >
            {frame && <img src={frame} alt="" draggable={false} className="absolute inset-0 size-full object-contain"
              onLoad={signingIn ? () => connection.current?.send({ t: "meeting_frame_rendered" }) : undefined}
              onError={signingIn ? () => connection.current?.send({ t: "meeting_frame_rendered" }) : undefined} />}
            {masked && <div className="absolute inset-0 flex items-center justify-center bg-canvas text-fg-muted">{t("browser.masked")}</div>}
            {act && !held && act.x !== undefined && act.y !== undefined && (
              <div className="pointer-events-none absolute flex items-start gap-0.5" style={{ left: `${act.x * 100}%`, top: `${act.y * 100}%` }}>
                <Cursor size={20} aria-hidden />
                <Pill>{agentName(act.agentId)}</Pill>
              </div>
            )}
            {inHand && !signingIn && <div className="pointer-events-none absolute inset-0 rounded-card inset-ring-2 inset-ring-accent" aria-hidden />}
          </div>
          {!signingIn && !held && mayControl && <TakeOver label={text("take")} onPress={() => send({ t: "take" })} />}
          </div>
        )}
      </div>
      {!signingIn && (activity || control) && (
        <div className="flex flex-none flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 text-small text-fg-muted" role="status">
          <span className="flex min-w-0 items-center gap-3">{activity}</span>
          <span className="ml-auto">{control}</span>
        </div>
      )}
      {meetingAccount && (
        <div className="flex shrink-0 justify-end border-t border-border px-3.5 py-2.5">
          <Button variant="primary" isDisabled={!frame || savingAccount} onPress={() => {
            setSavingAccount(true)
            send({ t: "save_meeting_account" })
          }}>{savingAccount ? meetingAccount.savingLabel : meetingAccount.saveLabel}</Button>
        </div>
      )}
      {error && (
        <p role="alert" className="m-0 px-3.5 py-3 text-small text-danger">
          {error}
        </p>
      )}
    </div>
  )
}
