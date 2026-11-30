// Settings (GPUI screens/settings/mod.rs): the sections down the left with a search on top, one at a time on the right in
// a centred column. Part A's sections (General, Providers, Suggestions, Storage, Audit) live in this folder; part B's come
// from ./sections-b. The search finds a setting by its title or description and opens it washed and in view.
import { t } from "@zorel/i18n"
import { Brain, Gauge, KeyRound, ListChecks, Plug, Puzzle, Search as SearchIcon, Shield, SlidersHorizontal, Smartphone, Sun, Users, Box, X } from "lucide-react"
import { type ComponentType, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { NavLink, Navigate, Route, Routes, useNavigate, useParams } from "react-router"
import { IconButton } from "@zorel/ui"
import { engine } from "../../engine.ts"
import { platform } from "../../platform"
import { useResource } from "../../state/resource.ts"
import { TopBar } from "../../shell/top-bar"
import { applySavedAccent } from "./accent.ts"
import Appearance from "./appearance.tsx"
import Audit from "./audit.tsx"
import General from "./general.tsx"
import { logFailure } from "./parts.tsx"
import Providers from "./providers.tsx"
import { SECTION_ORDER, count, find, snippet, step, type Found, type Range, type SectionId } from "./search.ts"
import { sectionsB } from "./sections-b/index.ts"
import { shell } from "./shell.ts"
import Storage from "./storage.tsx"
import Suggestions from "./suggestions.tsx"
import "./settings.css"

interface SectionEntry {
  id: string
  name: string
  Icon: ComponentType<{ size?: number; "aria-hidden"?: boolean }>
  Component: ComponentType
  teamOnly?: boolean
  /** Reachable by its route only (no nav entry). */
  hidden?: boolean
}

const ICONS: Record<string, SectionEntry["Icon"]> = {
  general: SlidersHorizontal, team: Users, phone: Smartphone, providers: KeyRound, connectors: Plug, suggestions: ListChecks,
  skills: Puzzle, processes: Gauge, storage: Box, audit: Shield, appearance: Sun
}

/** The sections in the prototype's order: part A's own, part B's from their list (a menu entry each, the embedded ones none). */
export function sectionList(): SectionEntry[] {
  const a: SectionEntry[] = [
    { id: "general", name: t("settings.general.title"), Icon: ICONS.general!, Component: General },
    { id: "providers", name: t("settings.providers"), Icon: ICONS.providers!, Component: Providers },
    { id: "suggestions", name: t("settings.suggestions"), Icon: ICONS.suggestions!, Component: Suggestions },
    { id: "storage", name: t("settings.storage"), Icon: ICONS.storage!, Component: Storage },
    { id: "audit", name: t("settings.audit"), Icon: ICONS.audit!, Component: Audit },
    // The app is dark only for now: Appearance has its code but no way in from the nav.
    { id: "appearance", name: t("settings.appearance"), Icon: ICONS.appearance!, Component: Appearance, hidden: true }
  ]
  const b: SectionEntry[] = sectionsB
    .filter((s) => !s.embedded && (!s.needs || platform.supports(s.needs)))
    .map((s) => ({ id: s.id, name: t(s.labelKey), Icon: ICONS[s.id] ?? Brain, Component: s.Component, teamOnly: s.onlyOnTeamServer, hidden: !(SECTION_ORDER as readonly string[]).includes(s.id) }))
  const all = [...a, ...b]
  const rank = (id: string) => ((SECTION_ORDER as readonly string[]).indexOf(id) + 1 || 99)
  return all.sort((x, y) => rank(x.id) - rank(y.id))
}

const HINT_LEAD = 24
const IS_MAC = typeof navigator !== "undefined" && /Mac/.test(navigator.platform)
const FIND_KEY = { mac: "⌘F", other: "Ctrl F" } as const

function Marked({ text, range }: { text: string; range: Range | null }) {
  if (!range) return <>{text}</>
  return <>{text.slice(0, range.start)}<mark className="zr-found-mark">{text.slice(range.start, range.end)}</mark>{text.slice(range.end)}</>
}

export default function Settings() {
  const navigate = useNavigate()
  const [query, setQuery] = useState("")
  const [lit, setLit] = useState(0)
  const [team, setTeam] = useState(false)
  const body = useRef<HTMLDivElement>(null)
  const [reveal, setReveal] = useState<{ anchor: string; key: number } | null>(null)
  const accounts = useResource(() => engine.settings.accounts(), [])
  const findInput = useRef<HTMLInputElement>(null)

  // Mod+F focuses the search in the top bar, as on Memória.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(IS_MAC ? event.metaKey : event.ctrlKey) || event.key.toLowerCase() !== "f" || event.shiftKey || event.altKey) return
      event.preventDefault()
      findInput.current?.focus()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  useEffect(() => {
    applySavedAccent()
    shell.isTeamServer().then(setTeam).catch(logFailure("settings: team server"))
  }, [])

  const sections = useMemo(() => sectionList().filter((s) => !s.teamOnly || team), [team])
  const found = useMemo(() => find(query.trim(), { sections: sections.map((s) => ({ id: s.id, name: s.name })), team }), [query, sections, team])
  const searching = query.trim() !== ""

  // The search's pick: its section (a provider's page) and its row washed and brought into view, once the page has drawn it.
  useEffect(() => {
    if (!reveal) return
    let tries = 0
    let frame = 0
    const look = () => {
      const row = [...(body.current?.querySelectorAll<HTMLElement>("[data-anchor]") ?? [])].find((el) => el.dataset.anchor === reveal.anchor)
      if (row) {
        if (typeof row.scrollIntoView === "function") row.scrollIntoView({ block: "center" })
        row.classList.add("zr-set-anchor-flash")
        setTimeout(() => row.classList.remove("zr-set-anchor-flash"), 1200)
      } else if (tries++ < 30) frame = requestAnimationFrame(look)
    }
    frame = requestAnimationFrame(look)
    return () => cancelAnimationFrame(frame)
  }, [reveal])

  const open = useCallback((f: Found) => {
    setQuery("")
    setLit(0)
    navigate(`/settings/${f.section}${f.provider ? `/${f.provider}` : ""}`)
    if (f.anchor) setReveal({ anchor: f.anchor, key: Date.now() })
  }, [navigate])

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") return setQuery("")
    if (!searching) return
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault()
      setLit((at) => step(at, found.length, e.key === "ArrowDown") ?? 0)
    } else if (e.key === "Enter" && found[lit]) open(found[lit])
  }

  const accountCount = accounts.state.kind === "ready" ? accounts.state.data.length : 0
  const countOf = (id: string) => (searching ? count(found, id) : id === "providers" ? accountCount : 0)

  return (
    <div className="zr-settings">
      <TopBar title={t("settings.title")}>
        <label className="mem-search zr-settings-find">
          <SearchIcon size={15} aria-hidden />
          <input ref={findInput} className="zr-settings-find-input" type="search" role="combobox" aria-expanded={searching} aria-controls="settings-found" aria-label={t("settings.find.placeholder")} placeholder={t("settings.find.placeholder")} value={query} onChange={(e) => { setQuery(e.target.value); setLit(0) }} onKeyDown={onKeyDown} />
          {searching ? <IconButton icon={X} label={t("select.clear")} onPress={() => setQuery("")} /> : <kbd className="mem-search-key">{FIND_KEY[IS_MAC ? "mac" : "other"]}</kbd>}
        </label>
      </TopBar>
      <nav className="zr-settings-nav" aria-label={t("settings.sections")}>
        {sections.filter((s) => !s.hidden).map((s) => (
          <NavLink key={s.id} to={`/settings/${s.id}`} className={({ isActive }) => `zr-settings-link${isActive && !searching ? " is-active" : ""}`} onClick={() => setQuery("")}>
            <s.Icon size={16} aria-hidden />
            <span>{s.name}</span>
            {countOf(s.id) > 0 && <span className="zr-settings-count">{countOf(s.id)}</span>}
          </NavLink>
        ))}
      </nav>
      <div className="zr-settings-body" ref={body}>
        <div className="zr-settings-col">
          {searching ? (
            <Results found={found} query={query.trim()} lit={lit} sections={sections} onLit={setLit} onOpen={open} />
          ) : (
            <Routes>
              <Route index element={<Navigate to="general" replace />} />
              <Route path=":section/*" element={<SectionView sections={sections} />} />
            </Routes>
          )}
        </div>
      </div>
    </div>
  )
}

function SectionView({ sections }: { sections: SectionEntry[] }) {
  const { section } = useParams()
  const entry = sections.find((s) => s.id === section)
  if (!entry) return <Navigate to="/settings/general" replace />
  const View = entry.Component
  return <View />
}

function Results({ found, query, lit, sections, onLit, onOpen }: { found: Found[]; query: string; lit: number; sections: SectionEntry[]; onLit: (i: number) => void; onOpen: (f: Found) => void }) {
  if (found.length === 0) return <p className="zr-note" role="status">{t("settings.find.empty", { query })}</p>
  const groups: Array<{ section: SectionId; items: Array<{ f: Found; ix: number }> }> = []
  found.forEach((f, ix) => {
    const last = groups.at(-1)
    if (last?.section === f.section) last.items.push({ f, ix })
    else groups.push({ section: f.section, items: [{ f, ix }] })
  })
  return (
    <div id="settings-found" role="listbox" aria-label={t("settings.title")} className="zr-set-stack">
      {groups.map((g) => (
        <section key={g.section} className="zr-set-group">
          <header className="zr-set-head"><h2>{sections.find((s) => s.id === g.section)?.name ?? g.section}</h2></header>
          {g.items.map(({ f, ix }) => {
            const line = f.inHint ? snippet(f.hint, f.inHint, HINT_LEAD) : { text: f.hint, range: null }
            return (
              <div key={ix} role="option" aria-selected={ix === lit} tabIndex={-1} className={`zr-found${ix === lit ? " is-lit" : ""}`} onMouseMove={() => ix !== lit && onLit(ix)} onClick={() => onOpen(f)}>
                <div className="zr-set-name"><Marked text={f.title} range={f.inTitle} /></div>
                {line.text && <div className="zr-set-hint"><Marked text={line.text} range={line.range} /></div>}
              </div>
            )
          })}
        </section>
      ))}
    </div>
  )
}
