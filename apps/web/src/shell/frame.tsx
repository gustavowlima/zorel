// The app's frame (GPUI app.rs): the sidebar, a top bar with Back and the screen's <TopBar>, the screen (an inset panel), the command palette and the
// shortcuts (the registry is shortcuts.ts): Mod+K the palette, Mod+. the sidebar, Mod+N a new chat, Mod+, Settings.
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
import { paths } from "./navigation"
import { Palette, type Target } from "./palette"
import { updatePrefs, usePrefs } from "./prefs"
import { QuitDialog } from "./quit-dialog"
import { ServerUpdateBanner } from "./server-update"
import { useShortcut } from "./shortcuts"
import { Sidebar } from "./sidebar"
import { usePaused } from "./sidebar-foot"
import { ShellProvider } from "./store"
import { PageControlsSlot, TopBarSlot } from "./top-bar"

/** Below this window width the sidebar stays folded, whatever was chosen. */
const NARROW_QUERY = "(max-width: 900px)"

function useNarrow() {
  const [narrow, setNarrow] = useState(() => typeof matchMedia === "function" && matchMedia(NARROW_QUERY).matches)
  useEffect(() => {
    if (typeof matchMedia !== "function") return
    const query = matchMedia(NARROW_QUERY)
    const on = () => setNarrow(query.matches)
    query.addEventListener("change", on)
    return () => query.removeEventListener("change", on)
  }, [])
  return narrow
}

export function Frame() {
  const navigate = useNavigate()
  const location = useLocation()
  const prefs = usePrefs()
  const narrow = useNarrow()
  const [palette, setPalette] = useState(false)
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  const [controls, setControls] = useState<HTMLElement | null>(null)
  const [over, setOver] = useState<HTMLElement | null>(null)
  const pageControls = useMemo(() => ({ slot: controls, setSlot: setControls, over }), [controls, over])
  const pause = usePaused()
  const folded = prefs.sidebarFolded || narrow

  useShortcut("palette", () => setPalette((open) => !open))
  useShortcut("sidebar", () => updatePrefs((p) => ({ sidebarFolded: !p.sidebarFolded })))
  useShortcut("home", () => navigate(paths.home()))
  useShortcut("settings", () => navigate(paths.settings))

  const pick = (target: Target) => {
    setPalette(false)
    if ("go" in target) navigate(target.go)
    else updatePrefs((p) => ({ sidebarFolded: !p.sidebarFolded }))
  }

  return (
    <ShellProvider>
      <div className="flex h-full bg-frame">
        <Sidebar folded={folded} pause={pause} onPalette={() => setPalette(true)} />
        <div className="flex min-w-0 flex-1 flex-col bg-frame pr-3 pb-3">
          {/* macOS overlay title bar: folded, the window controls (~70px) overhang the 56px rail, so the strip starts after them.
              "deep": the screen's bar fills the strip, and its title and empty space move the window too (double-click: zoom); buttons and fields don't. */}
          <div className="flex h-(--topbar-h) flex-none items-center gap-1.5 px-[calc(var(--page-pad)+1px)] [:root[data-titlebar=overlay]_&]:data-[folded]:pl-7.5" data-folded={folded || undefined} data-tauri-drag-region="deep">
            <div ref={setSlot} className="flex min-w-0 flex-1 self-stretch" />
          </div>
          {pause.paused && <Banner tone="warning" action={t("pause.resume")} onAction={pause.toggle} card icon={Pause} className="mb-2">{t("pause.banner")}</Banner>}
          <AppUpdateBanner />
          <ServerUpdateBanner />
          {/* The screen: an inset rounded panel on the black frame. Settings scrolls its own column, so the panel must not add a second scrollbar. */}
          <div ref={setOver} className="relative z-20 h-0 flex-none" />
          <main data-chat-canvas={/^\/chat\/[^/]+(?:\/|$)/.test(location.pathname) || undefined} className="zr-screen-canvas min-h-0 flex-1 overflow-auto rounded-panel border border-border bg-canvas [view-transition-name:screen] has-[.zr-settings]:overflow-clip">
            <TopBarSlot.Provider value={slot}>
              <PageControlsSlot.Provider value={pageControls}>
                <Suspense fallback={<Loading />}>
                  <ScreenBoundary resetKey={location.pathname}><Outlet /></ScreenBoundary>
                </Suspense>
              </PageControlsSlot.Provider>
            </TopBarSlot.Provider>
          </main>
        </div>
        <NewAgentHost />
        <QuitDialog />
        {palette && <Palette onClose={() => setPalette(false)} onPick={pick} />}
      </div>
    </ShellProvider>
  )
}
