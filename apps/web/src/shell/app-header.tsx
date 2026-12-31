// The app's header: one bar across the top of the window, the same on every screen. What belongs to a screen (its title, tabs and
// actions) is in the screen's own bar under it (top-bar.tsx). A phone has its tabs instead (phone-tabs.tsx).
import { t } from "@zorel/i18n"
import { ArrowLeft, ArrowRight, Bell, PanelLeft, Search, type ZIcon } from "@zorel/icons"
import { cx, IconButton, Popover, Skeleton, Tooltip } from "@zorel/ui"
import { lazy, Suspense, useRef, useState } from "react"
import { useLocation, useNavigate, useNavigationType } from "react-router"
import { defineMessages } from "../state/messages"
import { BrandMark } from "./brand-mark"
import { paths } from "./navigation"
import { LOCAL_PLACES, NewWorkspaceDialog, PlaceSwitcher } from "./places"
import { useShortcutLabel } from "./shortcuts"
import { useShell } from "./store"

const Inbox = lazy(() => import("../screens/inbox"))

const m = defineMessages({
  en: { back: "Back", forward: "Forward" },
  "pt-BR": { back: "Voltar", forward: "Avançar" }
})

function Tool({ icon, label, disabled = false, here = false, onPress }: { icon: ZIcon; label: string; disabled?: boolean; here?: boolean; onPress?: () => void }) {
  return (
    <Tooltip text={label}>
      <IconButton icon={icon} iconSize={18} size="sm" label={label} isDisabled={disabled} className={cx("text-fg-muted", here && "bg-select text-fg")} {...(onPress && { onPress })} />
    </Tooltip>
  )
}

/** Where the window is in its own history (React Router numbers its entries), and how far forward it can go. */
function useHistory() {
  useLocation()
  const pushed = useNavigationType() === "PUSH"
  const at: number = window.history.state?.idx ?? 0
  const last = useRef(at)
  last.current = pushed ? at : Math.max(at, last.current)
  return { back: at > 0, forward: at < last.current }
}

/** `column`: the list beside the rail; without `toggle` the screen has a menu of its own there. */
export function AppHeader({ onPalette, column }: { onPalette: () => void; column: { open: boolean; toggle?: (() => void) | undefined } }) {
  const { pending } = useShell()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const keycap = useShortcutLabel()
  const history = useHistory()
  const [workspace, setWorkspace] = useState(false)
  // Notifications: a look over the screen one is on, with a way to their own page. On that page the bell only says where you are.
  const [inbox, setInbox] = useState(false)
  const atInbox = pathname === paths.inbox
  return (
    // macOS draws the window's own buttons over the start of the bar; its empty space moves the window.
    <header className="relative flex h-11 flex-none items-center gap-0.5 pr-3 [:root[data-titlebar=overlay]_&]:pl-18" data-tauri-drag-region="deep">
      <span className="pointer-events-none grid w-13 flex-none place-items-center text-fg" role="img" aria-label={t("app.name")}><BrandMark className="size-6.5" /></span>
      <Tool icon={PanelLeft} label={`${t("palette.toggleSidebar")} (${keycap("sidebar")})`} disabled={!column.toggle} onPress={() => column.toggle?.()} />
      <Tool icon={ArrowLeft} label={m("back")} disabled={!history.back} onPress={() => navigate(-1)} />
      <Tool icon={ArrowRight} label={m("forward")} disabled={!history.forward} onPress={() => navigate(1)} />
      <button type="button" onClick={onPalette} className="absolute left-1/2 flex h-7 w-[min(28rem,38%)] -translate-x-1/2 cursor-default items-center gap-2 rounded-[8px] border border-border bg-surface px-2.5 text-left text-small text-fg-muted transition-colors duration-(--dur-fast) hover:bg-hover hover:text-fg">
        <Search size={16} aria-hidden className="flex-none" />
        <span className="min-w-0 flex-1 truncate">{t("nav.searchOrGo")}</span>
        <span aria-hidden className="flex-none text-label text-fg-dim">{keycap("palette")}</span>
      </button>
      <span className="relative ml-auto inline-flex">
        <Popover
          label={t("nav.notifications")}
          placement="bottom end"
          body="menu"
          className="max-h-[min(46rem,calc(100vh-4rem))]! w-115 overflow-x-hidden p-0"
          isOpen={inbox && !atInbox}
          onOpenChange={(open) => setInbox(open && !atInbox)}
          trigger={<Tool icon={Bell} label={pending > 0 ? `${t("nav.notifications")}, ${pending}` : t("nav.notifications")} here={inbox || atInbox} />}
        >
          <Suspense fallback={<Skeleton rows={4} className="p-5" label={t("common.loading")} />}><Inbox onLeave={() => setInbox(false)} /></Suspense>
        </Popover>
        {pending > 0 && <i className="pointer-events-none absolute top-1 right-1 size-2 rounded-full bg-warning ring-2 ring-frame" aria-hidden />}
      </span>
      <PlaceSwitcher places={LOCAL_PLACES} onNew={() => setWorkspace(true)} />
      {workspace && <NewWorkspaceDialog places={LOCAL_PLACES} onClose={() => setWorkspace(false)} />}
    </header>
  )
}
