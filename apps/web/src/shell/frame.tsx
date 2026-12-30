// The app's frame (GPUI app.rs): the rail, the column beside it, one sheet with the screen's <TopBar> and the screen, the command palette and the
// shortcuts (the registry is shortcuts.ts): Mod+K the palette, Mod+. the column, Mod+N a new chat, Mod+, Settings.
// TODO(multi-engine): Mod+1..9 switch place (workspace or server) once the Rust shell lists them (places.tsx).
import { t } from "@zorel/i18n"
import { Pause } from "@zorel/icons"
import { Banner } from "@zorel/ui"
import { Suspense, useEffect, useMemo, useState } from "react"
import { Outlet, useLocation, useNavigate } from "react-router"
import { Loading } from "../components/loaded"
import { ScreenBoundary } from "../components/screen-boundary"
import { NewAgentHost } from "../screens/agents/new-agent/new-agent-host"
import { AppUpdateBanner } from "./app-update"
import { paths, PLACES, placeOf } from "./navigation"
import { Palette, type Target } from "./palette"
import { PhoneMenu } from "./phone-menu"
import { useKeyboardRoom, useMedia, usePhone } from "./phone-nav"
import { updatePrefs, usePrefs } from "./prefs"
import { QuitDialog } from "./quit-dialog"
import { Rail } from "./rail"
import { useScreenScroll } from "./screen-scroll"
import { ServerUpdateBanner } from "./server-update"
import { useShortcut } from "./shortcuts"
import { SideColumnSlot, useRoomWanted } from "./side-column"
import { Sidebar } from "./sidebar"
import { usePaused } from "./sidebar-foot"
import { ShellProvider } from "./store"
import { PageControlsSlot, PhoneMenuOpener, TopBarSlot } from "./top-bar"

/** Below this window width the projects column stays folded, whatever was chosen; on a phone (the `phone:` styles) the Zorel menu takes the place of both (phone-menu.tsx). */
const NARROW_QUERY = "(max-width: 900px)"

export function Frame() {
  const navigate = useNavigate()
  const location = useLocation()
  const prefs = usePrefs()
  const narrow = useMedia(NARROW_QUERY)
  const phone = usePhone()
  useKeyboardRoom(phone)
  const [nav, setNav] = useState(false)
  const [palette, setPalette] = useState(false)
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  const [controls, setControls] = useState<HTMLElement | null>(null)
  const [over, setOver] = useState<HTMLElement | null>(null)
  const pageControls = useMemo(() => ({ slot: controls, setSlot: setControls, over }), [controls, over])
  const screenScroll = useScreenScroll()
  const pause = usePaused()
  // The column beside the rail: projects and channels beside a chat or a project, a screen's own menu in Settings, nothing elsewhere.
  const [side, setSide] = useState<HTMLElement | null>(null)
  const [peek, setPeek] = useState(false)
  const inSettings = location.pathname.startsWith(paths.settings)
  const roomWanted = useRoomWanted()
  // Kept open (or folded) by choice where there is room; elsewhere it opens for one visit.
  const kept = !narrow && !roomWanted && PLACES.some((p) => p.lists && p.id === placeOf(location.pathname, location.search))
  const listsOpen = kept ? !prefs.sidebarFolded : peek
  const column = !phone && (inSettings ? "menu" : listsOpen ? "lists" : undefined)
  const toggleSidebar = () => (phone ? setNav((open) => !open) : kept ? updatePrefs((p) => ({ sidebarFolded: !p.sidebarFolded })) : setPeek((open) => !open))
  // Going somewhere closes the phone's menu and the column opened for one visit, the page already open too (each visit is a new location).
  // biome-ignore lint/correctness/useExhaustiveDependencies: the visit is the trigger
  useEffect(() => (setNav(false), setPeek(false)), [location])

  useShortcut("palette", () => setPalette((open) => !open))
  useShortcut("sidebar", toggleSidebar)
  useShortcut("home", () => navigate(paths.home()))
  useShortcut("settings", () => navigate(paths.settings))

  const pick = (target: Target) => {
    setPalette(false)
    if ("go" in target) navigate(target.go)
    else toggleSidebar()
  }

  const openPalette = () => {
    setNav(false)
    setPalette(true)
  }

  return (
    <ShellProvider>
      <div className="flex h-full bg-frame pad-safe phone:bg-canvas">
        {phone ? <PhoneMenu isOpen={nav} onClose={() => setNav(false)} onSearch={openPalette} pause={pause} /> : <Rail pause={pause} onPalette={openPalette} lists={{ open: listsOpen, toggle: toggleSidebar }} />}
        {column && (
          <aside className="flex w-62 flex-none flex-col py-3 pr-3 pl-1 [:root[data-titlebar=overlay]_&]:pt-10" ref={column === "menu" ? setSide : undefined} key={column}>
            {column === "lists" && <Sidebar onFold={toggleSidebar} />}
          </aside>
        )}
        {/* The sheet: one rounded panel on the black frame, with the screen's bar on top and the screen under it. */}
        <div className="my-2 mr-2 flex min-w-0 flex-1 flex-col overflow-hidden rounded-panel border border-border bg-canvas phone:m-0 phone:rounded-none phone:border-0 phone:[view-transition-name:screen]">
          {/* macOS overlay title bar: with the rail alone, the window controls (~70px) overhang it, so the bar starts after them.
              "deep": the screen's bar fills the strip, and its title and empty space move the window too (double-click: zoom); buttons and fields don't. */}
          <div className="flex flex-none items-center has-[>:empty]:hidden phone:relative phone:isolate phone:min-h-(--topbar-h) phone:px-3 [:root[data-titlebar=overlay]_&]:data-[folded]:pl-7.5" data-folded={(!phone && !column) || undefined} data-tauri-drag-region="deep">
            <div ref={setSlot} className="flex min-w-0 flex-1 self-stretch" />
          </div>
          {pause.paused && <Banner tone="warning" action={t("pause.resume")} onAction={pause.toggle} card icon={Pause} className="mx-3 mb-2">{t("pause.banner")}</Banner>}
          {/* Elsewhere they are in the rail. */}
          {phone && <AppUpdateBanner />}
          {phone && <ServerUpdateBanner />}
          {/* The screen. Settings scrolls its own column, so this must not add a second scrollbar. */}
          <div ref={setOver} className="relative z-20 h-0 flex-none" />
          <main {...screenScroll} data-chat-canvas={/^\/chat\/[^/]+(?:\/|$)/.test(location.pathname) || undefined} className="zr-screen-canvas min-h-0 flex-1 overflow-auto bg-canvas [view-transition-name:screen] phone:[view-transition-name:none] has-[.zr-settings]:overflow-clip">
            <PhoneMenuOpener.Provider value={phone ? toggleSidebar : undefined}>
            <SideColumnSlot.Provider value={side}>
            <TopBarSlot.Provider value={slot}>
              <PageControlsSlot.Provider value={pageControls}>
                <Suspense fallback={<Loading />}>
                  <ScreenBoundary resetKey={location.pathname}><Outlet /></ScreenBoundary>
                </Suspense>
              </PageControlsSlot.Provider>
            </TopBarSlot.Provider>
            </SideColumnSlot.Provider>
            </PhoneMenuOpener.Provider>
          </main>
        </div>
        <NewAgentHost />
        <QuitDialog />
        {palette && <Palette onClose={() => setPalette(false)} onPick={pick} />}
      </div>
    </ShellProvider>
  )
}
