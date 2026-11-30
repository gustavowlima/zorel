// Memory (spec 036 phase 2; the port of apps/desktop/src/screens/memory): what the agents know about you and your work,
// three ways, switched in the strip: its facts as a list, the same facts as a map, and its pages. The owner tab is shared
// by the list and the map (as in the GPUI screen), and `?owner=` opens the list on one owner.
import { t } from "@zorel/i18n"
import { Segmented } from "@zorel/ui"
import { useState } from "react"
import { Navigate, Route, Routes, useLocation, useNavigate, useSearchParams } from "react-router"
import { MemoryContext, useLoadedMemory } from "./data"
import { FactsView } from "./facts-view"
import { MapView } from "./map-view"
import { PagesView } from "./pages-view"

const VIEW_KEY = "zorel.memory.view"
const readView = () => {
  try {
    return globalThis.localStorage?.getItem(VIEW_KEY)
  } catch {
    return null // storage blocked: the list
  }
}
const rememberView = (view: string) => {
  try {
    globalThis.localStorage?.setItem(VIEW_KEY, view)
  } catch {}
}

const VIEWS = [
  { id: "facts", path: "/memory", label: "memory.list" },
  { id: "map", path: "/memory/map", label: "memory.map" },
  { id: "pages", path: "/memory/pages", label: "memory.pages" }
] as const

export default function Memory() {
  const data = useLoadedMemory()
  const [params] = useSearchParams()
  const [tab, setTab] = useState(params.get("owner") ?? "all")
  const location = useLocation()
  const navigate = useNavigate()
  const current = location.pathname.includes("/memory/pages") ? "pages" : location.pathname.endsWith("/memory/map") ? "map" : "facts"
  // A visit to the list opens the map when that is the view the person left on (the Pages tab is never remembered).
  const returning = current === "facts" && !params.get("owner") && readView() === "map"
  if (returning) return <Navigate to="/memory/map" replace />

  return (
    <MemoryContext.Provider value={data}>
      <section className="mem">
        <header className="mem-strip">
          <Segmented role="tabs"
            label={t("memory.view")}
            options={VIEWS.map((view) => ({ id: view.id, label: t(view.label) }))}
            value={current}
            onChange={(id) => {
              const view = VIEWS.find((each) => each.id === id)!
              if (id !== "pages") rememberView(id)
              navigate(view.path)
            }}
          />
        </header>
        <div className="mem-body">
          <Routes>
            <Route index element={<FactsView tab={tab} onTab={setTab} />} />
            <Route path="map" element={<MapView tab={tab} onTab={setTab} />} />
            <Route path="pages/*" element={<PagesView />} />
            <Route path="*" element={<Navigate to="/memory" replace />} />
          </Routes>
        </div>
      </section>
    </MemoryContext.Provider>
  )
}
