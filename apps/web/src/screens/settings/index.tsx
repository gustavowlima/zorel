// Settings (GPUI screens/settings/mod.rs): the sections' menu, with its search, in the column beside the rail (on a phone the
// list is a page of its own), one section at a time in a centred column. Part A's sections (General, Providers, Suggestions, Storage, Audit) live in this folder; part B's come
// from ./sections-b. The search finds a setting by its title or description and opens it washed and in view.
import { t } from "@zorel/i18n"
import { Bell, Brain, Gauge, Key, ListCheck, Lock, Plug, Puzzle, Search, Shield, Laptop, Gear, Smartphone, Sun, People, Person, Package, Terminal } from "@zorel/icons"
import { type ComponentType, useContext, useEffect, useMemo, useRef, useState } from "react"
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate, useParams } from "react-router"
import { cx, IconButton, SearchField } from "@zorel/ui"
import { platform } from "../../platform"
import { useScreenSearch } from "../../shell/screen-search"
import { usePhone } from "../../shell/phone-nav"
import { useShortcut } from "../../shell/shortcuts"
import { SideColumn } from "../../shell/side-column"
import { PageControlsSlot, TopBar } from "../../shell/top-bar"
import { defineMessages } from "../../state/messages"
import { applySavedAccent } from "./accent"
import { providerPage } from "./provider-data"
import Appearance from "./appearance"
import Audit from "./audit"
import General from "./general"
import MeetingSettings, { meetingsText } from "./meetings"
import { Hint, SetStack, logFailure } from "./parts"
import { NotifyGroup } from "./notify"
import Providers from "./providers"
import Profile from "./profile"
import { SECTION_GROUPS, SECTION_ORDER, count, find, snippet, step, type Found, type Range, type SectionId } from "./search"
import { sectionsB } from "./sections-b/index"
import { shell } from "./shell"
import Storage from "./storage"
import Suggestions from "./suggestions"

/** A nav row: quiet until hovered, raised when it is the open section. */
const NAV_LINK = "flex h-8.5 flex-none items-center gap-2.5 rounded-row px-2.5 text-body-sm text-fg-muted no-underline touch:h-11 transition-[background-color,color] duration-(--dur-fast) ease-out hover:bg-hover hover:text-fg active:bg-select motion-reduce:transition-none"

const groupTitle = defineMessages({
  en: { you: "", team: "Team", connections: "Connections", server: "Server" },
  "pt-BR": { you: "", team: "Time", connections: "Conexões", server: "Servidor" }
})

/** Sections with tables or charts that read better wider than the reading column. */
const WIDE = new Set(["audit", "processes"])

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
  general: Gear, notifications: Bell, team: People, devices: Laptop, phone: Smartphone, providers: Key, connectors: Plug, mcp: Terminal, vault: Lock, suggestions: ListCheck,
  skills: Puzzle, processes: Gauge, storage: Package, audit: Shield, appearance: Sun
}

/** The sections in the prototype's order: part A's own, part B's from their list (a menu entry each, the embedded ones none). */
export function sectionList(): SectionEntry[] {
  const a: SectionEntry[] = [
    { id: "general", name: t("settings.general.title"), Icon: ICONS.general!, Component: General },
    { id: "notifications", name: t("settings.notifications"), Icon: ICONS.notifications!, Component: Notifications },
    { id: "providers", name: t("settings.providers"), Icon: ICONS.providers!, Component: Providers },
    { id: "suggestions", name: t("settings.suggestions"), Icon: ICONS.suggestions!, Component: Suggestions },
    { id: "meetings", name: meetingsText("title"), Icon: People, Component: MeetingSettings },
    { id: "storage", name: t("settings.storage"), Icon: ICONS.storage!, Component: Storage },
    { id: "audit", name: t("settings.audit"), Icon: ICONS.audit!, Component: Audit },
    // The app is dark only for now: Appearance has its code but no way in from the nav.
    { id: "appearance", name: t("settings.appearance"), Icon: ICONS.appearance!, Component: Appearance, hidden: true }
  ]
  if (platform.kind === "web") {
    a.push({ id: "profile", name: t("settings.profile.title"), Icon: Person, Component: Profile })
  }
  const b: SectionEntry[] = sectionsB
    .filter((s) => !s.embedded && (!s.needs || platform.supports(s.needs)))
    .map((s) => ({ id: s.id, name: typeof s.labelKey === "function" ? s.labelKey() : t(s.labelKey), Icon: ICONS[s.id] ?? Brain, Component: s.Component, teamOnly: s.onlyOnTeamServer, hidden: !(SECTION_ORDER as readonly string[]).includes(s.id) }))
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
  const { pathname } = useLocation()
  // On a phone the list and the section are two pages: /settings is the list, and a section has a way back to it.
  const phone = usePhone()
  const inSection = /^\/settings\/./.test(pathname)
  useEffect(() => {
    if (body.current) body.current.scrollTop = 0
  }, [pathname])
  const [reveal, setReveal] = useState<{ anchor: string; key: number } | null>(null)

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

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!searching) return
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault()
      setLit((at) => step(at, found.length, e.key === "ArrowDown") ?? 0)
    } else if (e.key === "Enter" && found[lit]) open(found[lit])
  }

  // A phone opens the search from its top bar; a wide window from the head of the menu's column.
  const change = (next: string) => { setQuery(next); setLit(0) }
  const combobox = { role: "combobox", "aria-expanded": searching, "aria-controls": "settings-found" } as const
  const search = useScreenSearch({ label: t("settings.find.placeholder"), value: query, onChange: change, onKeyDown, enabled: phone, ...combobox })
  const [finding, setFinding] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const fieldOpen = finding || searching
  const closeFind = () => { setFinding(false); change("") }
  useShortcut("find", () => { setFinding(true); field.current?.focus() }, { enabled: !phone })
  useEffect(() => {
    if (finding) field.current?.focus()
  }, [finding])

  const open = (f: Found) => {
    search.close()
    closeFind()
    navigate(`/settings/${f.section}${f.provider ? `/${f.provider}` : ""}`)
    if (f.anchor) setReveal({ anchor: f.anchor, key: Date.now() })
  }

  // A section's own controls stand at the end of its title; on a phone, in the top bar.
  const frameControls = useContext(PageControlsSlot)
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  const controls = useMemo(() => ({ slot, setSlot, over: null }), [slot])
  const section = pathname.split("/")[2]
  const current = sections.find((s) => s.id === section)
  const detail = section === "providers" && providerPage(pathname.split("/")[3] ?? "") !== null

  const countOf = (id: string) => (searching ? count(found, id) : 0)
  const groups = SECTION_GROUPS.map((g) => ({ id: g.id, items: g.sections.flatMap((id) => sections.filter((s) => s.id === id && !s.hidden)) })).filter((g) => g.items.length > 0)
  const links = groups.map((g) => (
    <div key={g.id} className="flex flex-col gap-0.5">
      {groupTitle(g.id) && <h3 className="m-0 px-2.5 pt-5 pb-1.5 text-small leading-small font-normal text-fg-muted">{groupTitle(g.id)}</h3>}
      {g.items.map((s) => (
        <NavLink key={s.id} to={`/settings/${s.id}`} className={({ isActive }) => cx(NAV_LINK, isActive && !searching && "bg-raised text-fg")} onClick={closeFind}>
          <s.Icon size={phone ? 20 : 16} aria-hidden />
          <span className="min-w-0 flex-1 truncate">{s.name}</span>
          {countOf(s.id) > 0 && <span className="text-small text-fg-muted tabular-nums">{countOf(s.id)}</span>}
        </NavLink>
      ))}
    </div>
  ))

  return (
    <div className="zr-settings flex h-full min-h-0">
      {phone ? (
        <>
          {/* A provider's page goes back to the providers, the rest to the list. */}
          <TopBar title={current?.name || t("settings.title")} {...(inSection && { back: { label: detail ? t("settings.providers") : t("settings.title"), onPress: () => navigate(detail ? "/settings/providers" : "/settings") } })}>
            {search.button}
          </TopBar>
          <nav data-away={inSection || searching || undefined} className="w-full flex-none overflow-y-auto px-2 py-3 data-[away]:hidden [&_a]:gap-3.5 [&_a]:text-body" aria-label={t("settings.sections")}>
            {links}
          </nav>
        </>
      ) : (
        <SideColumn>
          <div className="flex min-h-0 w-full flex-1 flex-col">
            <div className="flex flex-none items-center gap-2 pt-1 pb-2 pl-2.5">
              <h2 className="m-0 min-w-0 flex-1 truncate text-lead leading-lead font-semibold text-fg">{t("settings.title")}</h2>
              <IconButton icon={Search} label={t("settings.find.placeholder")} aria-expanded={fieldOpen} onPress={() => (fieldOpen ? closeFind() : setFinding(true))} />
            </div>
            {fieldOpen && (
              <SearchField inputRef={field} fill size="sm" className="mb-2 flex-none" label={t("settings.find.placeholder")} value={query} onChange={change} {...combobox}
                onKeyDown={(e) => (e.key === "Escape" ? closeFind() : onKeyDown(e))} />
            )}
            <nav className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-2" aria-label={t("settings.sections")}>{links}</nav>
          </div>
        </SideColumn>
      )}
      <div data-away={!inSection && !searching || undefined} className="min-w-0 flex-1 overflow-y-auto phone:data-[away]:hidden" ref={body}>
        <div className={cx("mx-auto flex w-full flex-col gap-12 px-(--page-pad) pt-9 pb-16 phone:gap-8 phone:pt-3 phone:pb-8", WIDE.has(section ?? "") && !searching ? "max-w-266" : "max-w-186")}>
          {search.bar}
          {!phone && !detail && (searching || current) && (
            <header className="-mb-1 flex min-h-10 flex-wrap items-center gap-x-4 gap-y-3" data-tauri-drag-region="deep">
              <h1 className="m-0 min-w-0 flex-1 text-headline leading-headline font-semibold tracking-[-0.03em] text-fg">{searching ? t("settings.title") : current?.name}</h1>
              {!searching && <div ref={setSlot} className="flex flex-wrap items-center justify-end gap-2" />}
            </header>
          )}
          <PageControlsSlot.Provider value={phone ? frameControls : controls}>
            {searching ? (
              <Results found={found} query={query.trim()} lit={lit} sections={sections} onLit={setLit} onOpen={open} />
            ) : (
              <Routes>
                <Route index element={phone ? null : <Navigate to="general" replace />} />
                <Route path=":section/*" element={<SectionView sections={sections} ready={team !== undefined} />} />
              </Routes>
            )}
          </PageControlsSlot.Provider>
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
          <header><h2 className="m-0 text-title leading-title font-semibold tracking-[-0.02em] text-fg">{sections.find((s) => s.id === g.section)?.name ?? g.section}</h2></header>
          {g.items.map(({ f, ix }) => {
            const line = f.inHint ? snippet(f.hint, f.inHint, HINT_LEAD) : { text: f.hint, range: null }
            return (
              // biome-ignore lint/a11y/useKeyWithClickEvents: the search field owns the keyboard (arrows move the highlight, Enter opens it); the option itself is never focused
              <div key={ix} role="option" aria-selected={ix === lit} tabIndex={-1} className={cx("flex cursor-default flex-col gap-0.5 rounded-inset px-3 py-2.5", (ix === lit) && "bg-control")} onMouseMove={() => ix !== lit && onLit(ix)} onClick={() => onOpen(f)}>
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
