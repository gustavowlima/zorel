// The rail (52px, icons only): the mark, search, the places, "More", and at its foot what needs the person and where they work.
// The words of an icon come beside it on hover and on focus. The places are one tree, one Tab stop; dragged, they keep their order.
import { t } from "@zorel/i18n"
import { Tooltip, IconButton, cx } from "@zorel/ui"
import { Bell, Chart, Gear, More, Pause, Play, Search, type ZIcon } from "@zorel/icons"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { useLocation, useNavigate } from "react-router"
import { defineMessages } from "../state/messages"
import { AppUpdateCard } from "./app-update"
import { BrandMark } from "./brand-mark"
import { MorePlaces } from "./more-places"
import { chatOf, paths, type Place, PLACES, placeOf } from "./navigation"
import { flip, lifted, mergePlaces, ordered } from "./order"
import { LOCAL_PLACES, NewWorkspaceDialog, PlaceSwitcher } from "./places"
import { updatePrefs, usePrefs } from "./prefs"
import { ActiveMarker, DropSlot } from "./row-parts"
import { rowStyles } from "./row-styles"
import { ServerUpdateCard } from "./server-update"
import { useShortcutLabel } from "./shortcuts"
import type { PauseState } from "./sidebar-foot"
import { useShell } from "./store"
import { useNavTree } from "./use-nav-tree"
import { useReorder } from "./use-reorder"

const m = defineMessages({
  en: { more: "More", show: "show the list", hide: "hide the list" },
  "pt-BR": { more: "Mais", show: "mostrar a lista", hide: "esconder a lista" }
})

// On macOS (overlay title bar) the window controls sit above its first icon (the top padding).
const RAIL = "relative flex min-h-0 w-13 flex-none flex-col items-center bg-frame py-3 [:root[data-titlebar=overlay]_&]:pt-10"
const HERE = "bg-select text-fg"

const savePlaces = (group: string, ids: string[]) => group === "places" && updatePrefs(() => ({ places: ids }))

export interface RailProps {
  pause: PauseState
  onPalette: () => void
  /** The column of projects and channels: whether it shows, and the press that folds or opens it (its place, pressed again). */
  lists: { open: boolean; toggle: () => void }
}

export function Rail({ pause, onPalette, lists }: RailProps) {
  const { chats, statuses, pending } = useShell()
  const prefs = usePrefs()
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  const keycap = useShortcutLabel()
  const [moreOpen, setMoreOpen] = useState(false)
  const [workspace, setWorkspace] = useState(false)
  const [tip, setTip] = useState<{ words: string; at: number }>()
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
    const top = chats.filter((c) => !c.parentId)
    return (chats.find((c) => c.id === visited.current) ?? ordered(top, lifted(chats, statuses))[0])?.id
  }
  const go = (p: Place) => {
    if (p.id === place && p.lists) return lists.toggle()
    const chat = p.id === "nav-chats" ? lastChat() : undefined
    navigate(chat ? paths.chat(chat) : p.path === "" || p.id === "nav-chats" ? paths.home() : `/${p.path}`)
  }

  const all = reorder.display("places", mergePlaces(prefs.places, PLACES.map((p) => p.id))).flatMap((id) => PLACES.filter((p) => p.id === id))
  const shown = all.filter((p) => !prefs.hidden.includes(p.id))
  const hidden = all.filter((p) => prefs.hidden.includes(p.id))
  const inMore = hidden.some((p) => p.id === place) || pathname === paths.usage || pathname.startsWith(paths.settings)

  const nav = useNavTree({
    items: [{ id: "search-rail", label: t("nav.searchOrGo") }, ...shown.map((p) => ({ id: p.id, label: t(p.label), group: "places" })), { id: "more-places", label: m("more") }],
    current: inMore ? "more-places" : place,
    onReorder: (id, down) => shown.some((p) => p.id === id) && reorder.step("places", id, down)
  })
  const icon = (id: string, Icon: ZIcon, label: string, active: boolean, onClick: () => void, hint?: string) => {
    const say = (e: { currentTarget: HTMLElement }) => {
      const at = e.currentTarget.getBoundingClientRect()
      setTip({ words: hint ? `${label} · ${hint}` : label, at: at.top + at.height / 2 })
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
      <span className="mb-3 grid h-9 flex-none place-items-center text-fg" role="img" aria-label={t("app.name")}><BrandMark className="size-7" /></span>
      <nav aria-label={t("nav.label")} className="relative min-h-0 w-full flex-1 overflow-y-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" onScroll={() => setTip(undefined)} data-reorder-scroll>
        <DropSlot at={reorder.slot} />
        {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (tree) comes from the `tree` spread of useNavTree, which the rule cannot see. */}
        <div aria-label={t("nav.label")} {...nav.tree} className="flex flex-col items-center gap-1">
          <div {...icon("search-rail", Search, t("nav.searchOrGo"), false, onPalette, keycap("palette"))} className={cx(rowStyles({ kind: "rail" }), "mb-4")} />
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
          rest={[
            { id: "usage", label: t("nav.usage"), icon: Chart, run: () => navigate(paths.usage) },
            { id: "settings", label: t("nav.settings"), icon: Gear, run: () => navigate(paths.settings) },
            { id: "pause", label: t(pause.paused ? "pause.resume" : "pause.all"), icon: pause.paused ? Play : Pause, run: pause.toggle }
          ]}
        />
      </nav>
      <AppUpdateCard folded />
      <ServerUpdateCard folded />
      <div className="flex flex-none flex-col items-center gap-2 pt-2">
        <Waiting count={pending} here={pathname === paths.inbox} onPress={() => navigate(paths.inbox)} />
        <PlaceSwitcher places={LOCAL_PLACES} onNew={() => setWorkspace(true)} />
      </div>
      {tip && <Tip at={tip.at}>{tip.words}</Tip>}
      {workspace && <NewWorkspaceDialog places={LOCAL_PLACES} onClose={() => setWorkspace(false)} />}
    </aside>
  )
}

/** What waits for the person: amber, as everywhere. */
function Waiting({ count, here, onPress }: { count: number; here: boolean; onPress: () => void }) {
  return (
    <span className="relative inline-flex">
      <Tooltip text={t("nav.notifications")}>
        <IconButton icon={Bell} iconSize={20} label={count > 0 ? `${t("nav.notifications")}, ${count}` : t("nav.notifications")} className={cx("size-9 text-fg-muted", here && HERE)} onPress={onPress} />
      </Tooltip>
      {count > 0 && <i className="pointer-events-none absolute top-1.75 right-1.75 size-2 rounded-full bg-warning ring-2 ring-frame" aria-hidden />}
    </span>
  )
}

/** The name of the icon under the pointer: the rail's rows are not buttons, so the shared Tooltip cannot hold them. */
function Tip({ at, children }: { at: number; children: ReactNode }) {
  return <span aria-hidden className="pointer-events-none fixed left-14 z-50 -translate-y-1/2 animate-fade-in rounded-item border border-border-floating bg-float px-2.5 py-1.5 text-small whitespace-nowrap text-fg-secondary shadow-float" style={{ top: at }}>{children}</span>
}
