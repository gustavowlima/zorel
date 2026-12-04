// The command palette (GPUI screens/palette.rs): what is typed narrows the places, chats, projects and agents by their
// names, and from two characters on the engine searches every message, once typing has paused. Up and Down move,
// Enter goes, Escape closes.
// TODO(settings): the GPUI palette also lists Settings rows found by its search index (settings/search.rs); that index
// belongs to the settings slice and is not offered here yet.
import { formatAge, t, type MessageKey } from "@zorel/i18n"
import { Dialog } from "@zorel/ui"
import { AlarmClock, Bell, Brain, Calendar, ChartColumn, FileText, Folder, House, Layers, ListChecks, MessageCircle, Orbit, PanelLeftClose, Plus, Search, Settings } from "lucide-react"
import type { LucideIcon } from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"
import { engine } from "../engine"
import { chatTitle } from "./labels"
import { paths } from "./navigation"
import { holds, query, SEARCH_PAUSE_MS, searchesMessages } from "./rules"
import { useShell } from "./store"

export type Target = { go: string } | { toggleSidebar: true }

interface Entry {
  label: string
  hint?: string
  icon: LucideIcon
  target: Target
  keywords: string
}

const entry = (label: string, icon: LucideIcon, target: Target, extra = ""): Entry => ({ label, icon, target, keywords: `${label} ${extra}` })

/** The places the palette can go to, in their order. */
function placeEntries(): Entry[] {
  const place = (key: MessageKey, icon: LucideIcon, target: Target, extra?: MessageKey) => entry(t(key), icon, target, extra ? t(extra) : "")
  return [
    place("nav.homeScreen", House, { go: paths.home() }),
    place("nav.tasks", ListChecks, { go: "/tasks" }),
    place("nav.agenda", Calendar, { go: "/agenda" }),
    place("nav.notifications", Bell, { go: paths.inbox }),
    place("nav.agents", Orbit, { go: paths.agents }),
    place("nav.newAgent", Plus, { go: `${paths.agents}/new` }),
    place("nav.routines", AlarmClock, { go: "/routines" }),
    place("nav.memory", Brain, { go: "/memory" }, "nav.knowledge"),
    place("nav.pages", FileText, { go: "/memory/pages" }, "nav.knowledge"),
    place("nav.skills", Layers, { go: `${paths.settings}/skills` }),
    place("nav.usage", ChartColumn, { go: paths.usage }),
    place("nav.settings", Settings, { go: paths.settings }),
    place("agents.withAi", Plus, { go: `${paths.agents}/builder` }),
    place("nav.newChat", Plus, { go: paths.home() }),
    place("palette.toggleSidebar", PanelLeftClose, { toggleSidebar: true })
  ]
}

export function Palette({ onClose, onPick }: { onClose: () => void; onPick: (target: Target) => void }) {
  const { chats, projects, agents } = useShell()
  const [typed, setTyped] = useState("")
  const [selected, setSelected] = useState(0)
  const [hits, setHits] = useState<Awaited<ReturnType<typeof engine.workspaces.searchMessages>>>([])
  const list = useRef<HTMLDivElement>(null)
  const q = query(typed)

  useEffect(() => {
    if (!searchesMessages(q)) return setHits([])
    let live = true
    const timer = setTimeout(
      () =>
        engine.workspaces.searchMessages(q).then(
          (found) => live && setHits(found),
          (e: unknown) => {
            console.warn("search", e)
            if (live) setHits([])
          }
        ),
      SEARCH_PAUSE_MS
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [q])

  const groups = useMemo(() => {
    const has = (text: string) => holds(text, q)
    const typedOnly = q !== ""
    const chatEntries = !typedOnly ? [] : chats.filter((c) => !c.parentId && has(chatTitle(c))).slice(0, 8).map((c) => ({ ...entry(chatTitle(c), MessageCircle, { go: paths.chat(c.id) }), hint: formatAge(c.lastAt ?? c.createdAt) }))
    const messages = hits.map((h) => {
      const chat = chats.find((c) => c.id === h.chatId)
      return { ...entry(h.snippet, Search, { go: paths.chat(h.chatId, h.messageId) }), hint: `${chat ? chatTitle(chat) : ""} · ${formatAge(h.at)}` }
    })
    const projectEntries = !typedOnly ? [] : projects.filter((p) => has(p.name)).slice(0, 5).map((p) => entry(p.name, Folder, { go: paths.home(p.id) }))
    const agentEntries = !typedOnly ? [] : agents.filter((a) => has(a.name) || has(a.title)).slice(0, 5).map((a) => ({ ...entry(a.name, Orbit, { go: paths.agent(a.id) }), hint: a.title || undefined }))
    const places = placeEntries().filter((e) => has(e.keywords))
    return ([
      [t("nav.chats"), chatEntries],
      [t("palette.messages"), messages],
      [t("nav.projects"), projectEntries],
      [t("nav.agents"), agentEntries],
      [t("palette.go"), places]
    ] as [string, Entry[]][]).filter(([, items]) => items.length > 0)
  }, [q, chats, projects, agents, hits])

  const flat = groups.flatMap(([, items]) => items)
  const confirm = (at = selected) => flat[at] && onPick(flat[at].target)
  useEffect(() => {
    list.current?.querySelector(`#palette-option-${selected}`)?.scrollIntoView?.({ block: "nearest" })
  }, [selected])

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (flat.length > 0 && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault()
      setSelected((s) => (s + (event.key === "ArrowDown" ? 1 : -1) + flat.length) % flat.length)
    } else if (event.key === "Enter") {
      event.preventDefault()
      confirm()
    }
  }

  let index = -1
  return (
    <Dialog title={t("palette.label")} isOpen onClose={onClose} width={576}>
      <div className="sh-palette">
        <input
          autoFocus
          role="combobox"
          aria-expanded
          aria-controls="palette-list"
          aria-activedescendant={flat.length > 0 ? `palette-option-${selected}` : undefined}
          aria-label={t("palette.label")}
          className="zr-input"
          placeholder={t("palette.placeholder")}
          value={typed}
          onChange={(e) => (setTyped(e.target.value), setSelected(0))}
          onKeyDown={onKeyDown}
        />
        <div id="palette-list" role="listbox" aria-label={t("palette.label")} ref={list} className="sh-palette-list">
          {flat.length === 0 && <p className="sh-empty">{t("palette.empty")}</p>}
          {groups.map(([title, items]) => (
            <div key={title} role="group" aria-label={title}>
              <div className="sh-palette-group" aria-hidden>{title}</div>
              {items.map((e) => {
                const at = ++index
                const Icon = e.icon
                return (
                  <div key={`${title}-${at}`} id={`palette-option-${at}`} role="option" aria-selected={at === selected} className="sh-palette-row" onMouseMove={() => setSelected(at)} onClick={() => confirm(at)}>
                    <Icon size={18} aria-hidden />
                    <span className="sh-palette-text">
                      <span className="sh-row-title">{e.label}</span>
                      {e.hint && <span className="sh-row-detail">{e.hint}</span>}
                    </span>
                  </div>
                )
              })}
            </div>
          ))}
        </div>
      </div>
    </Dialog>
  )
}
