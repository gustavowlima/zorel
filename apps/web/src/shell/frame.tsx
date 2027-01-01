// The app's frame (GPUI app.rs): the header across the top, the rail, the column beside it, one sheet with the screen's <TopBar> and the screen, the command palette and the
// shortcuts (the registry is shortcuts.ts): Mod+K the palette, Mod+. the column, Mod+N a new chat, Mod+, Settings.
// TODO(multi-engine): Mod+1..9 switch place (workspace or server) once the Rust shell lists them (places.tsx).
import { t } from "@zorel/i18n"
import { Pause } from "@zorel/icons"
import { Banner, cx } from "@zorel/ui"
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { Outlet, useLocation, useNavigate } from "react-router"
import { Loading } from "../components/loaded"
import { ScreenBoundary } from "../components/screen-boundary"
import { NewAgentHost } from "../screens/agents/new-agent/new-agent-host"
import { AppHeader } from "./app-header"
import { AppUpdateBanner } from "./app-update"
import { paths, PLACES, placeOf } from "./navigation"
import { Palette, type Target } from "./palette"
import { PaletteOpener, PhoneTabs } from "./phone-tabs"
import { useKeyboardRoom, useMedia, usePhone } from "./phone-nav"
import { updatePrefs, usePrefs } from "./prefs"
import { QuitDialog } from "./quit-dialog"
import { Rail } from "./rail"
import { useScreenScroll } from "./screen-scroll"
import { ServerUpdateBanner } from "./server-update"
import { useShortcut } from "./shortcuts"
import { SideColumnSlot } from "./side-column"
import { Sidebar } from "./sidebar"
import { usePaused } from "./sidebar-foot"
import { ShellProvider } from "./store"
import { PageControlsSlot, TopBarSlot } from "./top-bar"

/** Below this window width the projects column stays folded, whatever was chosen; on a phone (the `phone:` styles) the tabs take the place of both (phone-tabs.tsx). */
const NARROW_QUERY = "(max-width: 900px)"

const COLUMN = "flex w-62 flex-none flex-col pt-1 pb-3 pr-3 pl-1"

export function Frame() {
  const navigate = useNavigate()
  const location = useLocation()
  const prefs = usePrefs()
  const narrow = useMedia(NARROW_QUERY)
  const phone = usePhone()
  useKeyboardRoom(phone)
  const [palette, setPalette] = useState(false)
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  const [controls, setControls] = useState<HTMLElement | null>(null)
  const [over, setOver] = useState<HTMLElement | null>(null)
  const pageControls = useMemo(() => ({ slot: controls, setSlot: setControls, over }), [controls, over])
  const screenScroll = useScreenScroll()
  const pause = usePaused()
  // The column beside the rail: projects and channels beside a chat or a project, a screen's own list in Settings and the customer chats, nothing elsewhere.
  const [side, setSide] = useState<HTMLElement | null>(null)
  const [peek, setPeek] = useState(false)
  const here = placeOf(location.pathname, location.search)
  const ownMenu = PLACES.some((p) => p.menu && p.id === here)
  // Kept open (or folded) by choice where there is room; elsewhere it opens for one visit.
  const kept = !narrow && PLACES.some((p) => p.lists && p.id === here)
  const listsOpen = kept ? !prefs.sidebarFolded : peek
  const column = !phone && (ownMenu ? "menu" : listsOpen ? "lists" : undefined)
  // Folding by hand slides the column behind the rail, so it stays until it is there; going to another screen changes it at once.
  const lists = useRef<HTMLDivElement>(null)
  const [sliding, setSliding] = useState(false)
  const toggleSidebar = () => {
    setSliding(true)
    if (kept) updatePrefs((p) => ({ sidebarFolded: !p.sidebarFolded }))
    else setPeek((open) => !open)
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: turning around halfway (listsOpen) starts another wait
  useLayoutEffect(() => {
    if (!sliding) return
    let current = true
    const moves = lists.current?.getAnimations?.() ?? []
    void Promise.allSettled(moves.map((move) => move.finished)).then(() => current && setSliding(false))
    return () => { current = false }
  }, [sliding, listsOpen])
  // biome-ignore lint/correctness/useExhaustiveDependencies: the visit is the trigger
  useLayoutEffect(() => setSliding(false), [location])
  // Going somewhere closes the column opened for one visit, the page already open too (each visit is a new location).
  // biome-ignore lint/correctness/useExhaustiveDependencies: the visit is the trigger
  useEffect(() => setPeek(false), [location])

  useShortcut("palette", () => setPalette((open) => !open))
  useShortcut("sidebar", toggleSidebar)
  useShortcut("home", () => navigate(paths.home()))
  useShortcut("settings", () => navigate(paths.settings))

  const pick = (target: Target) => {
    setPalette(false)
    if ("go" in target) navigate(target.go)
    else toggleSidebar()
  }

  const openPalette = () => setPalette(true)

  return (
    <ShellProvider>
      <div className="flex h-full flex-col bg-frame pad-safe phone:bg-canvas">
        {!phone && <AppHeader onPalette={openPalette} column={{ open: listsOpen, toggle: ownMenu ? undefined : toggleSidebar }} />}
        <div className="flex min-h-0 flex-1">
        {!phone && <Rail pause={pause} lists={{ open: listsOpen, toggle: toggleSidebar }} />}
        {/* With no number linked the customer chats have no list, and an empty column would be a hole. */}
        {column === "menu" && <aside className={cx(COLUMN, here === "nav-desk" && "empty:hidden")} ref={setSide} />}
        {!phone && !ownMenu && (listsOpen || sliding) && (
          <div ref={lists} className="flex w-62 flex-none justify-end overflow-hidden transition-[width,opacity] duration-240 ease-out data-[closed]:w-0 data-[closed]:opacity-0 data-[sliding]:starting:w-0 data-[sliding]:starting:opacity-0 motion-reduce:transition-none"
            data-closed={!listsOpen || undefined} data-sliding={sliding || undefined} inert={!listsOpen}>
            <aside className={COLUMN}><Sidebar /></aside>
          </div>
        )}
        {/* The sheet: one rounded panel on the black frame, with the screen's bar on top and the screen under it. */}
        <div className="mr-2 mb-2 flex min-w-0 flex-1 flex-col overflow-hidden rounded-panel border border-border bg-canvas phone:m-0 phone:rounded-none phone:border-0 phone:[view-transition-name:screen]">
          <div className="flex flex-none items-center has-[>:empty]:hidden phone:relative phone:isolate phone:min-h-(--topbar-h) phone:px-3">
            <div ref={setSlot} className="flex min-w-0 flex-1 self-stretch" />
          </div>
          {pause.paused && <Banner tone="warning" action={t("pause.resume")} onAction={pause.toggle} card icon={Pause} className="mx-3 mb-2">{t("pause.banner")}</Banner>}
          {/* Elsewhere they are in the rail. */}
          {phone && <AppUpdateBanner />}
          {phone && <ServerUpdateBanner />}
          {/* The screen. Settings scrolls its own column, so this must not add a second scrollbar. */}
          <div ref={setOver} className="relative z-20 h-0 flex-none" />
          <main {...screenScroll} className="zr-fade-over min-h-0 flex-1 overflow-auto bg-canvas [view-transition-name:screen] phone:[view-transition-name:none] has-[.zr-settings]:overflow-clip">
            <PaletteOpener.Provider value={openPalette}>
            <SideColumnSlot.Provider value={side}>
            <TopBarSlot.Provider value={slot}>
              <PageControlsSlot.Provider value={pageControls}>
                <Suspense fallback={<Loading />}>
                  <ScreenBoundary resetKey={location.pathname}><Outlet /></ScreenBoundary>
                </Suspense>
              </PageControlsSlot.Provider>
            </TopBarSlot.Provider>
            </SideColumnSlot.Provider>
            </PaletteOpener.Provider>
          </main>
          {phone && <PhoneTabs />}
        </div>
        </div>
        <NewAgentHost />
        <QuitDialog />
        {palette && <Palette onClose={() => setPalette(false)} onPick={pick} />}
      </div>
    </ShellProvider>
  )
}
