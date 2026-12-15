// Settings (GPUI screens/settings/mod.rs): the sections down the left with a search on top, one at a time on the right in
// a centred column. Part A's sections (General, Providers, Suggestions, Storage, Audit) live in this folder; part B's come
// from ./sections-b. The search finds a setting by its title or description and opens it washed and in view.
import { t } from "@zorel/i18n"
import { Bell, Brain, Gauge, Key, ListCheck, Plug, Puzzle, Shield, Laptop, Sliders, Smartphone, Sun, People, Package, Close } from "@zorel/icons"
import { type ComponentType, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { NavLink, Navigate, Route, Routes, useNavigate, useParams } from "react-router"
import { IconButton, SearchField, cx } from "@zorel/ui"
import { engine } from "../../engine.ts"
import { platform } from "../../platform"
import { useResource } from "../../state/resource.ts"
import { useShortcut, useShortcutLabel } from "../../shell/shortcuts"
import { TopBar } from "../../shell/top-bar"
import { applySavedAccent } from "./accent.ts"
import Appearance from "./appearance.tsx"
import Audit from "./audit.tsx"
import General from "./general.tsx"
import { Hint, SetStack, logFailure } from "./parts.tsx"
import { NotifyGroup } from "./notify.tsx"
import Providers from "./providers.tsx"
import { SECTION_ORDER, count, find, snippet, step, type Found, type Range, type SectionId } from "./search.ts"
import { sectionsB } from "./sections-b/index.ts"
import { shell } from "./shell.ts"
import Storage from "./storage.tsx"
import Suggestions from "./suggestions.tsx"
import "./settings.css"

/** A nav row: quiet until hovered, washed with a hairline when it is the open section. */
const NAV_LINK = "flex h-(--nav-h) items-center gap-2.5 rounded-row px-3 text-body font-medium text-fg-secondary no-underline transition-[background-color,color] duration-(--dur-fast) ease-out hover:bg-hover hover:text-fg"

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
  general: Sliders, notifications: Bell, team: People, devices: Laptop, phone: Smartphone, providers: Key, connectors: Plug, suggestions: ListCheck,
  skills: Puzzle, processes: Gauge, storage: Package, audit: Shield, appearance: Sun
}

/** The sections in the prototype's order: part A's own, part B's from their list (a menu entry each, the embedded ones none). */
export function sectionList(): SectionEntry[] {
  const a: SectionEntry[] = [
    { id: "general", name: t("settings.general.title"), Icon: ICONS.general!, Component: General },
    { id: "notifications", name: t("settings.notifications"), Icon: ICONS.notifications!, Component: Notifications },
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

/** Notices and the chime: their own section, no longer a group lost in General. */
const Notifications = () => <SetStack><NotifyGroup /></SetStack>

const HINT_LEAD = 24

function Marked({ text, range }: { text: string; range: Range | null }) {
  if (!range) return <>{text}</>
  return <>{text.slice(0, range.start)}<mark className="rounded-tag bg-accent-soft text-accent-text">{text.slice(range.start, range.end)}</mark>{text.slice(range.end)}</>
}

export default function Settings() {
  const navigate = useNavigate()
  const [query, setQuery] = useState("")
  const [lit, setLit] = useState(0)
  // Undefined until the shell has said whether this is a team server: a deep link to a team section waits for the answer.
  const [team, setTeam] = useState<boolean>()
  const onTeam = team === true
  const body = useRef<HTMLDivElement>(null)
  const [reveal, setReveal] = useState<{ anchor: string; key: number } | null>(null)
  const accounts = useResource(() => engine.settings.accounts(), [])
  const findInput = useRef<HTMLInputElement>(null)

  // Mod+F focuses the search in the top bar, as on Memória.
  useShortcut("find", () => findInput.current?.focus())
  const keycap = useShortcutLabel()

  useEffect(() => {
    applySavedAccent()
    shell.isTeamServer()
      .catch((error: unknown) => {
        logFailure("settings: team server")(error)
        return false
      })
      .then(setTeam)
  }, [])

  const sections = useMemo(() => sectionList().filter((s) => !s.teamOnly || onTeam), [onTeam])
  const found = useMemo(() => find(query.trim(), { sections: sections.map((s) => ({ id: s.id, name: s.name })), team: onTeam }), [query, sections, onTeam])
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
    <div className="zr-settings flex h-full min-h-0">
      <TopBar title={t("settings.title")}>
        <SearchField
          size="sm"
          inputRef={findInput}
          role="combobox"
          aria-expanded={searching}
          aria-controls="settings-found"
          label={t("settings.find.placeholder")}
          value={query}
          onChange={(next) => { setQuery(next); setLit(0) }}
          onKeyDown={onKeyDown}
          trailing={searching ? <IconButton icon={Close} label={t("select.clear")} onPress={() => setQuery("")} /> : <kbd className="zr-search-key">{keycap("find")}</kbd>}
        />
      </TopBar>
      <nav className="flex w-57 flex-none flex-col gap-0.5 overflow-y-auto py-6 pl-7" aria-label={t("settings.sections")}>
        {sections.filter((s) => !s.hidden).map((s) => (
          <NavLink key={s.id} to={`/settings/${s.id}`} className={({ isActive }) => cx(NAV_LINK, isActive && !searching && "bg-select text-fg inset-ring-1 inset-ring-select-line")} onClick={() => setQuery("")}>
            <s.Icon size={16} aria-hidden />
            <span className="flex-1">{s.name}</span>
            {countOf(s.id) > 0 && <span className="text-small font-normal text-fg-muted tabular-nums">{countOf(s.id)}</span>}
          </NavLink>
        ))}
      </nav>
      <div className="min-w-0 flex-1 overflow-y-auto" ref={body}>
        <div className="zr-settings-col px-(--page-pad) py-6">
          {searching ? (
            <Results found={found} query={query.trim()} lit={lit} sections={sections} onLit={setLit} onOpen={open} />
          ) : (
            <Routes>
              <Route index element={<Navigate to="general" replace />} />
              <Route path=":section/*" element={<SectionView sections={sections} ready={team !== undefined} />} />
            </Routes>
          )}
        </div>
      </div>
    </div>
  )
}

function SectionView({ sections, ready }: { sections: SectionEntry[]; ready: boolean }) {
  const { section } = useParams()
  const entry = sections.find((s) => s.id === section)
  // A team section is not listed until the shell has answered: wait for that, then decide, instead of redirecting early.
  if (!entry) return ready ? <Navigate to="/settings/general" replace /> : null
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
    <SetStack id="settings-found" role="listbox" aria-label={t("settings.title")}>
      {groups.map((g) => (
        <section key={g.section} className="flex flex-col gap-2">
          <header><h2 className="m-0 text-body-xs leading-small font-normal text-fg-muted">{sections.find((s) => s.id === g.section)?.name ?? g.section}</h2></header>
          {g.items.map(({ f, ix }) => {
            const line = f.inHint ? snippet(f.hint, f.inHint, HINT_LEAD) : { text: f.hint, range: null }
            return (
              // biome-ignore lint/a11y/useKeyWithClickEvents: the search field owns the keyboard (arrows move the highlight, Enter opens it); the option itself is never focused
              <div key={ix} role="option" aria-selected={ix === lit} tabIndex={-1} className={cx("flex cursor-default flex-col gap-0.5 rounded-item px-3 py-2.5", (ix === lit) && "bg-control")} onMouseMove={() => ix !== lit && onLit(ix)} onClick={() => onOpen(f)}>
                <div className="font-medium"><Marked text={f.title} range={f.inTitle} /></div>
                {line.text && <Hint><Marked text={line.text} range={line.range} /></Hint>}
              </div>
            )
          })}
        </section>
      ))}
    </SetStack>
  )
}
