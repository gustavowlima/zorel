// The app's frame (GPUI app.rs): the sidebar, a top bar with Back and the screen's <TopBar>, the screen (an inset panel), the command palette and the
// shortcuts (the registry is shortcuts.ts): Mod+K the palette, Mod+B the sidebar, Mod+N a new chat, Mod+, Settings.
// TODO(multi-engine): Mod+1..9 switch place (workspace or server) once the Rust shell lists them (places.tsx).
import { t } from "@zorel/i18n"
import { IconButton, Skeleton } from "@zorel/ui"
import { ChevronLeft } from "lucide-react"
import { Suspense, useEffect, useState } from "react"
import { Outlet, useLocation, useNavigate } from "react-router"
import { NewAgentHost } from "../screens/agents/new-agent/new-agent-host"
import { paths } from "./navigation"
import { Palette, type Target } from "./palette"
import { updatePrefs, usePrefs } from "./prefs"
import { useShortcut } from "./shortcuts"
import { Sidebar } from "./sidebar"
import { ShellProvider } from "./store"
import { TopBarSlot } from "./top-bar"
import "./shell.css"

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
  // The history's position: react-router keeps `idx` in the history state.
  const canBack = ((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0 && location.key !== "default"

  return (
    <ShellProvider>
      <div className="sh-frame">
        <Sidebar folded={folded} onPalette={() => setPalette(true)} />
        <div className="sh-main">
          <div className="sh-strip" data-tauri-drag-region>
            <IconButton icon={ChevronLeft} label={t("nav.back")} isDisabled={!canBack} onPress={() => navigate(-1)} />
            <div ref={setSlot} className="sh-top-slot" data-tauri-drag-region />
          </div>
          <main className="sh-screen">
            <TopBarSlot.Provider value={slot}>
              <Suspense fallback={<div className="zr-skel-page"><Skeleton rows={5} label={t("common.loading")} /></div>}>
                <Outlet />
              </Suspense>
            </TopBarSlot.Provider>
          </main>
        </div>
        <NewAgentHost />
        {palette && <Palette onClose={() => setPalette(false)} onPick={pick} />}
      </div>
    </ShellProvider>
  )
}
