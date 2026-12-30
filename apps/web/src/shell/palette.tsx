// The command palette (GPUI screens/palette.rs): what is typed narrows the places, chats, projects and agents by their
// names, and from two characters on the engine searches every message, once typing has paused. Up and Down move,
// Enter goes, Escape closes.
// TODO(settings): the GPUI palette also lists Settings rows found by its search index (settings/search.rs); that index
// belongs to the settings slice and is not offered here yet.
import { formatAge, t, type MessageKey } from "@zorel/i18n"
import { Dialog } from "@zorel/ui"
import {
  Clock,
  Bell,
  Brain,
  Calendar,
  Chart,
  DocumentIcon,
  Folder,
  House,
  Layers,
  ListCheck,
  CommentIcon,
  Agent,
  PanelLeft,
  Plus,
  Search,
  Gear,
  type ZIcon
} from "@zorel/icons"
import { useEffect, useMemo, useRef, useState } from "react"
import { engine } from "../engine"
import { chatTitle } from "./labels"
import { newAgentHref } from "../screens/agents/new-agent/new-agent-host"
import { paths } from "./navigation"
import { RowDetail, RowText, RowTitle } from "./row-parts"
import { holds, query, SEARCH_PAUSE_MS, searchesMessages } from "./rules"
import { useShell } from "./store"

export type Target = { go: string } | { toggleSidebar: true }

interface Entry {
  label: string
  hint?: string
  icon: ZIcon
  target: Target
  keywords: string
}

const entry = (label: string, icon: ZIcon, target: Target, extra = ""): Entry => ({ label, icon, target, keywords: `${label} ${extra}` })

/** The places the palette can go to, in their order. */
function placeEntries(): Entry[] {
  const place = (key: MessageKey, icon: ZIcon, target: Target, extra?: MessageKey) => entry(t(key), icon, target, extra ? t(extra) : "")
  return [
    place("nav.homeScreen", House, { go: paths.home() }),
    place("nav.tasks", ListCheck, { go: "/tasks" }),
    place("nav.agenda", Calendar, { go: "/agenda" }),
    place("nav.notifications", Bell, { go: paths.inbox }),
    place("nav.agents", Agent, { go: paths.agents }),
    place("nav.newAgent", Plus, { go: newAgentHref() }),
    place("nav.routines", Clock, { go: "/routines" }),
    place("nav.memory", Brain, { go: "/memory" }, "nav.knowledge"),
    place("nav.pages", DocumentIcon, { go: "/memory/pages" }, "nav.knowledge"),
    place("nav.skills", Layers, { go: `${paths.settings}/skills` }),
    place("nav.usage", Chart, { go: paths.usage }),
    place("nav.settings", Gear, { go: paths.settings }),
    place("nav.newChat", Plus, { go: paths.home() }),
    place("palette.toggleSidebar", PanelLeft, { toggleSidebar: true })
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
    const chatEntries = !typedOnly ? [] : chats.filter((c) => !c.parentId && has(chatTitle(c))).slice(0, 8).map((c) => ({ ...entry(chatTitle(c), CommentIcon, { go: paths.chat(c.id) }), hint: formatAge(c.lastAt ?? c.createdAt) }))
    const messages = hits.map((h) => {
      const chat = chats.find((c) => c.id === h.chatId)
      return { ...entry(h.snippet, Search, { go: paths.chat(h.chatId, h.messageId) }), hint: `${chat ? chatTitle(chat) : ""} · ${formatAge(h.at)}` }
    })
    const projectEntries = !typedOnly ? [] : projects.filter((p) => has(p.name)).slice(0, 5).map((p) => entry(p.name, Folder, { go: paths.home(p.id) }))
    const agentEntries = !typedOnly ? [] : agents.filter((a) => has(a.name) || has(a.title)).slice(0, 5).map((a) => ({ ...entry(a.name, Agent, { go: paths.agent(a.id) }), hint: a.title || undefined }))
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
    <Dialog title={t("palette.label")} isOpen onClose={onClose} width={576}
      header={(title) => <div className="sr-only">{title}</div>}
      className="[&_.zr-dialog]:gap-0 [&_.zr-dialog]:p-0 phone:mb-auto"
    >
      <div className="flex h-13 items-center gap-2.5 border-b border-border px-4 text-fg-muted focus-within:text-fg-secondary">
        <Search size={18} aria-hidden />
        <input
          autoFocus
          role="combobox"
          aria-expanded
          aria-controls="palette-list"
          aria-activedescendant={flat.length > 0 ? `palette-option-${selected}` : undefined}
          aria-label={t("palette.label")}
          className="min-w-0 flex-1 self-stretch p-0 text-fg placeholder:text-fg-muted outline-none"
          placeholder={t("palette.placeholder")}
          value={typed}
          onChange={(e) => (setTyped(e.target.value), setSelected(0))}
          onKeyDown={onKeyDown}
        />
      </div>
      <div id="palette-list" role="listbox" aria-label={t("palette.label")} ref={list} className="max-h-[min(23.5rem,calc(var(--dialog-room)-4.5rem+2px))] overflow-y-auto overscroll-contain p-2">
        {flat.length === 0 && <p className="m-0 px-3 py-1 text-body-xs text-fg-muted">{t("palette.empty")}</p>}
        {groups.map(([title, items]) => (
          // biome-ignore lint/a11y/useSemanticElements: a `fieldset` brings form styling and sizing; this only names a group of options inside the listbox.
          <div key={title} role="group" aria-label={title}>
            {q && <div className="px-2.5 pt-2 pb-1 text-label text-fg-muted" aria-hidden>{title}</div>}
            {items.map((e) => {
              const at = ++index
              const Icon = e.icon
              return (
                // biome-ignore lint/a11y/useKeyWithClickEvents: options are chosen from the combobox input (arrows and Enter, aria-activedescendant); the click is for the pointer.
                // biome-ignore lint/a11y/useFocusableInteractive: focus stays on the combobox input, which points at the active option with aria-activedescendant.
                <div key={`${title}-${at}`} id={`palette-option-${at}`} role="option" aria-selected={at === selected} className="flex min-h-(--control-h) cursor-default items-center gap-2.5 rounded-inset px-2.5 py-1.5 text-fg-secondary aria-selected:bg-control aria-selected:text-fg" onMouseMove={() => setSelected(at)} onClick={() => confirm(at)}>
                  <Icon size={18} className="shrink-0 text-fg-muted" aria-hidden />
                  <RowText>
                    <RowTitle>{e.label}</RowTitle>
                    {e.hint && <RowDetail>{e.hint}</RowDetail>}
                  </RowText>
                </div>
              )
            })}
          </div>
        ))}
      </div>
    </Dialog>
  )
}
