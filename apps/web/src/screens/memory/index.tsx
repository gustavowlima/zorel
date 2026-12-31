// Memory (spec 036 phase 2; the port of apps/desktop/src/screens/memory): what the agents know about you and your work,
// three ways, switched in the strip: its facts as a list, the same facts as a map, and its pages. The owner tab is shared
// by the list and the map (as in the GPUI screen), and `?owner=` opens the list on one owner.
import { t } from "@zorel/i18n"
import { Plus } from "@zorel/icons"
import { Button, Segmented } from "@zorel/ui"
import { useState } from "react"
import { Navigate, Route, Routes, useLocation, useNavigate, useSearchParams } from "react-router"
import { read, write } from "../../platform/local-store"
import { useScreenSearch } from "../../shell/screen-search"
import { usePhone } from "../../shell/phone-nav"
import { TopBar } from "../../shell/top-bar"
import { MemoryContext, useLoadedMemory } from "./data"
import { FactsView } from "./facts-view"
import { MapView } from "./map-view"
import { PagesView } from "./pages-view"

const VIEW_KEY = "zorel.memory.view"
const readView = () => read(VIEW_KEY)
const rememberView = (view: string) => write(VIEW_KEY, view)

const VIEWS = [
  { id: "facts", path: "/memory", label: "memory.list" },
  { id: "map", path: "/memory/map", label: "memory.map" },
  { id: "pages", path: "/memory/pages", label: "memory.pages" }
] as const

export default function Memory() {
  const data = useLoadedMemory()
  const [params] = useSearchParams()
  const [tab, setTab] = useState(params.get("owner") ?? "all")
  const [query, setQuery] = useState("")
  const location = useLocation()
  const navigate = useNavigate()
  const phone = usePhone()
  const inPage = /\/memory\/pages\/./.test(location.pathname)
  const current = location.pathname.includes("/memory/pages") ? "pages" : location.pathname.endsWith("/memory/map") ? "map" : "facts"
  const search = useScreenSearch({ label: t("memory.search"), value: query, onChange: setQuery, enabled: current === "facts" })
  // A visit to the list opens the map when that is the view the person left on (the Pages tab is never remembered).
  const returning = current === "facts" && !params.get("owner") && readView() === "map"
  if (returning) return <Navigate to="/memory/map" replace />

  return (
    <MemoryContext.Provider value={data}>
      <TopBar title={t("memory.title")} {...(phone && inPage && { back: { label: t("pages.pages"), onPress: () => navigate("/memory/pages") } })}>
        {search.button}
        {/* biome-ignore lint/a11y/useValidAriaRole: "role" is the Segmented component prop that picks the tabs layout, not a DOM ARIA role */}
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
        {current === "pages" && !(phone && inPage) && !location.pathname.endsWith("/new") && <Button variant="primary" onPress={() => navigate("/memory/pages/new")}><Plus size={16} aria-hidden />{t("pages.new")}</Button>}
      </TopBar>
      <section className="mem">
        <div className="mem-body zr-fade-end">
          {search.bar}
          <Routes>
            <Route index element={<FactsView tab={tab} onTab={setTab} query={query} />} />
            <Route path="map" element={<MapView tab={tab} onTab={setTab} />} />
            <Route path="pages/*" element={<PagesView />} />
            <Route path="*" element={<Navigate to="/memory" replace />} />
          </Routes>
        </div>
      </section>
    </MemoryContext.Provider>
  )
}
