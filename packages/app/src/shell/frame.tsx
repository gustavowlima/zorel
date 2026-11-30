// The app's frame (GPUI app.rs): the sidebar, a strip with Back and Forward, the screen, the command palette and the
// shortcuts: Mod+K the palette, Mod+B the sidebar, Mod+N a new chat, Mod+, Settings.
// TODO(multi-engine): Mod+1..9 switch place (workspace or server) once the Rust shell lists them (places.tsx).
import { t } from "@zorel/i18n"
import { IconButton } from "@zorel/ui"
import { ArrowLeft, ArrowRight } from "lucide-react"
import { Suspense, useEffect, useState } from "react"
import { Outlet, useLocation, useNavigate } from "react-router"
import { paths } from "./navigation"
import { Palette, type Target } from "./palette"
import { updatePrefs, usePrefs } from "./prefs"
import { Sidebar } from "./sidebar"
import { ShellProvider } from "./store"
import "./shell.css"

const isMac = typeof navigator !== "undefined" && /Mac/.test(navigator.platform)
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
  const folded = prefs.sidebarFolded || narrow

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(isMac ? e.metaKey : e.ctrlKey) || e.altKey) return
      const action: Record<string, () => void> = {
        k: () => setPalette((open) => !open),
        b: () => updatePrefs((p) => ({ sidebarFolded: !p.sidebarFolded })),
        n: () => navigate(paths.home()),
        ",": () => navigate(paths.settings)
      }
      const run = e.shiftKey ? undefined : action[e.key.toLowerCase()]
      if (!run) return
      e.preventDefault()
      run()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [navigate])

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
          <div className="sh-strip">
            <IconButton icon={ArrowLeft} label={t("nav.back")} isDisabled={!canBack} onPress={() => navigate(-1)} />
            <IconButton icon={ArrowRight} label={t("nav.forward")} onPress={() => navigate(1)} />
          </div>
          <main className="sh-screen">
            <Suspense fallback={<p>{t("common.loading")}</p>}>
              <Outlet />
            </Suspense>
          </main>
        </div>
        {palette && <Palette onClose={() => setPalette(false)} onPick={pick} />}
      </div>
    </ShellProvider>
  )
}
