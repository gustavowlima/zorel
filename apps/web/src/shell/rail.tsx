// The rail (52px, icons only): the places and "More". The header above it (app-header.tsx) has the search, the notices and where you work.
// The words of an icon come beside it on hover and on focus. The places are one tree, one Tab stop; dragged, they keep their order.
import { t } from "@zorel/i18n"
import { More, Pause, Play, type ZIcon } from "@zorel/icons"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { useLocation, useNavigate } from "react-router"
import { defineMessages } from "../state/messages"
import { AppUpdateCard } from "./app-update"
import { MorePlaces } from "./more-places"
import { chatOf, paths, type Place, PLACES, placeOf } from "./navigation"
import { flip, lifted, mergePlaces, ordered } from "./order"
import { updatePrefs, usePrefs } from "./prefs"
import { ActiveMarker, DropSlot } from "./row-parts"
import { rowStyles } from "./row-styles"
import { ServerUpdateCard } from "./server-update"
import { useShortcutLabel } from "./shortcuts"
import type { PauseState } from "./sidebar-foot"
import { ownChats, useShell } from "./store"
import { useNavTree } from "./use-nav-tree"
import { useReorder } from "./use-reorder"
import { UsagePreview } from "./usage-preview"

const m = defineMessages({
  en: { more: "More", show: "show the list", hide: "hide the list" },
  "pt-BR": { more: "Mais", show: "mostrar a lista", hide: "esconder a lista" }
})

const RAIL = "relative flex min-h-0 w-13 flex-none flex-col items-center bg-frame pt-1 pb-3"

/** Not a place but a press, kept with them: it stops every agent, and starts them again. */
const PAUSE: Place = { id: "nav-pause", label: "pause.all", icon: Pause, path: "", tool: true }
/** What can have an icon of its own here. */
const OWN = [...PLACES.filter((p) => !p.inside), PAUSE]

const savePlaces = (group: string, ids: string[]) => group === "places" && updatePrefs(() => ({ places: ids }))

export interface RailProps {
  pause: PauseState
  /** The column of projects and channels: whether it shows, and the press that folds or opens it (its place, pressed again). */
  lists: { open: boolean; toggle: () => void }
}

export function Rail({ pause, lists }: RailProps) {
  const { chats, desk, statuses } = useShell()
  const prefs = usePrefs()
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  const keycap = useShortcutLabel()
  const [moreOpen, setMoreOpen] = useState(false)
  const [tip, setTip] = useState<{ id: string; words: string; at: number }>()
  const moreAt = useRef<HTMLDivElement>(null)
  const reorder = useReorder(savePlaces)
  const place = placeOf(pathname, search)

  // Chats opens where the person was; before any visit, on the latest one.
  const visited = useRef<string>(undefined)
  const openChat = chatOf(pathname)
  useEffect(() => {
    if (openChat) visited.current = openChat
  }, [openChat])
  const lastChat = () => {
    const top = ownChats(chats, desk)
    return (chats.find((c) => c.id === visited.current) ?? ordered(top, lifted(chats, statuses))[0])?.id
  }
  const go = (p: Place) => {
    if (p.id === PAUSE.id) return pause.toggle()
    if (p.id === place && p.lists) return lists.toggle()
    const chat = p.id === "nav-chats" ? lastChat() : undefined
    navigate(chat ? paths.chat(chat) : p.path === "" || p.id === "nav-chats" ? paths.home() : `/${p.path}`)
  }

  const own = OWN.filter((p) => !p.needs || desk.numbers.length > 0)
  const all = reorder.display("places", mergePlaces(prefs.places, own.map((p) => p.id))).flatMap((id) => own.filter((p) => p.id === id)).map((p): Place => (p.id === PAUSE.id && pause.paused ? { ...p, label: "pause.resume", icon: Play } : p))
  const shown = all.filter((p) => !prefs.hidden.includes(p.id))
  const hidden = all.filter((p) => prefs.hidden.includes(p.id))
  const inMore = hidden.some((p) => p.id === place)

  const nav = useNavTree({
    items: [...shown.map((p) => ({ id: p.id, label: t(p.label), group: "places" })), { id: "more-places", label: m("more") }],
    current: inMore ? "more-places" : place,
    onReorder: (id, down) => shown.some((p) => p.id === id) && reorder.step("places", id, down)
  })
  const icon = (id: string, Icon: ZIcon, label: string, active: boolean, onClick: () => void, hint?: string) => {
    const say = (e: { currentTarget: HTMLElement }) => {
      const at = e.currentTarget.getBoundingClientRect()
      setTip({ id, words: hint ? `${label} · ${hint}` : label, at: at.top + at.height / 2 })
    }
    const row = nav.row(id)
    return {
      ...row,
      "aria-level": 1,
      "aria-label": label,
      "aria-current": active ? ("page" as const) : undefined,
      "data-active": active || undefined,
      className: rowStyles({ kind: "rail" }),
      onClick: () => (setTip(undefined), onClick()),
      onPointerEnter: (e: React.PointerEvent<HTMLElement>) => e.pointerType === "mouse" && say(e),
      onPointerLeave: () => setTip(undefined),
      onFocus: (e: React.FocusEvent<HTMLElement>) => (row.onFocus(e), e.currentTarget.matches(":focus-visible") && say(e)),
      onBlur: () => setTip(undefined),
      children: (
        <>
          {active && <ActiveMarker of="rail" />}
          <Icon size={20} aria-hidden />
        </>
      )
    }
  }

  return (
    <aside className={RAIL} data-tauri-drag-region>
      <nav aria-label={t("nav.label")} className="relative min-h-0 w-full flex-1 overflow-y-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" onScroll={() => setTip(undefined)} data-reorder-scroll>
        <DropSlot at={reorder.slot} />
        {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (tree) comes from the `tree` spread of useNavTree, which the rule cannot see. */}
        <div aria-label={t("nav.label")} {...nav.tree} className="flex flex-col items-center gap-1">
          {shown.map((p) => (
            <div key={p.id} {...icon(p.id, p.icon, t(p.label), place === p.id, () => go(p), p.lists && place === p.id ? `${m(lists.open ? "hide" : "show")} (${keycap("sidebar")})` : undefined)} {...reorder.dragProps("places", p.id)} />
          ))}
          <div ref={moreAt} {...icon("more-places", More, m("more"), inMore || moreOpen, () => setMoreOpen(true))} aria-haspopup="dialog" />
        </div>
        <MorePlaces
          anchor={moreAt}
          open={moreOpen}
          onOpenChange={setMoreOpen}
          all={all}
          more={hidden}
          hidden={prefs.hidden}
          onGo={go}
          onToggle={(id) => updatePrefs((p) => ({ hidden: flip(p.hidden, id) }))}
        />
      </nav>
      <AppUpdateCard folded />
      <ServerUpdateCard folded />
      {tip && (tip.id === "nav-usage" ? <Card at={tip.at}><UsagePreview /></Card> : <Tip at={tip.at}>{tip.words}</Tip>)}
    </aside>
  )
}

/** The name of the icon under the pointer: the rail's rows are not buttons, so the shared Tooltip cannot hold them. */
function Tip({ at, children }: { at: number; children: ReactNode }) {
  return <span aria-hidden className="pointer-events-none fixed left-14 z-50 -translate-y-1/2 animate-fade-in rounded-item border border-border-floating bg-float px-2.5 py-1.5 text-small whitespace-nowrap text-fg-secondary shadow-float" style={{ top: at }}>{children}</span>
}

/** More than a name beside the icon: it grows away from the nearer edge of the window, so it is never cut. */
function Card({ at, children }: { at: number; children: ReactNode }) {
  const low = at > window.innerHeight / 2
  return <div aria-hidden className="pointer-events-none fixed left-14 z-50 w-84 animate-fade-in overflow-hidden rounded-block border border-border-floating bg-float shadow-float" style={low ? { bottom: Math.max(window.innerHeight - at - 20, 12) } : { top: Math.max(at - 20, 12) }}>{children}</div>
}
