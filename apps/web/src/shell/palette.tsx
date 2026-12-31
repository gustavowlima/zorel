// The command palette (GPUI screens/palette.rs): what is typed narrows the places, chats, projects and agents by their
// names, and from two characters on the engine searches every message, once typing has paused. The chips under the box keep
// one kind, whose whole list shows even with nothing typed. Up and Down move, Enter goes, Escape closes.
// TODO(settings): the GPUI palette also lists Settings rows found by its search index (settings/search.rs); that index
// belongs to the settings slice and is not offered here yet.
import { excerpt } from "@zorel/client"
import { formatAge, t, type MessageKey } from "@zorel/i18n"
import { Dialog, FilterChip } from "@zorel/ui"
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
import { FadeScroll } from "../components/fade-scroll"
import { engine } from "../engine"
import { defineMessages } from "../state/messages"
import { chatTitle } from "./labels"
import { newAgentHref } from "../screens/agents/new-agent/new-agent-host"
import { paths } from "./navigation"
import { RowDetail, RowText, RowTitle } from "./row-parts"
import { around, holds, query, SEARCH_PAUSE_MS, searchesMessages } from "./rules"
import { useShell } from "./store"

const m = defineMessages({
  en: { kinds: "What to look for", all: "All", messages: "Messages", type: "Type at least two letters to look in the messages." },
  "pt-BR": { kinds: "O que procurar", all: "Tudo", messages: "Mensagens", type: "Digite pelo menos duas letras para buscar nas mensagens." }
})

const KINDS = ["all", "chats", "projects", "agents", "messages", "go"] as const
type Kind = (typeof KINDS)[number]
/** How many of each kind show together; one kind alone shows up to `ALONE`. */
const TOGETHER = 6
const ALONE = 50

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
  const [kind, setKind] = useState<Kind>("all")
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

  const names: Record<Kind, string> = { all: m("all"), chats: t("nav.chats"), projects: t("nav.projects"), agents: t("nav.agents"), messages: m("messages"), go: t("palette.go") }
  const groups = useMemo(() => {
    const has = (text: string) => holds(text, q)
    const lists: Record<Exclude<Kind, "all">, () => Entry[]> = {
      chats: () => chats.filter((c) => !c.parentId && has(chatTitle(c))).map((c) => ({ ...entry(chatTitle(c), CommentIcon, { go: paths.chat(c.id) }), hint: formatAge(c.lastAt ?? c.createdAt) })),
      projects: () => projects.filter((p) => has(p.name)).map((p) => entry(p.name, Folder, { go: paths.home(p.id) })),
      agents: () => agents.filter((a) => has(a.name) || has(a.title)).map((a) => ({ ...entry(a.name, Agent, { go: paths.agent(a.id) }), hint: a.title || undefined })),
      messages: () => hits.map((h) => {
        const chat = chats.find((c) => c.id === h.chatId)
        return { ...entry(excerpt(h.snippet), CommentIcon, { go: paths.chat(h.chatId, h.messageId) }), hint: `${chat ? chatTitle(chat) : ""} · ${formatAge(h.at)}` }
      }),
      go: () => placeEntries().filter((e) => has(e.keywords))
    }
    // Together: the names first, the many messages last. With nothing typed, only the places.
    const shown = kind !== "all" ? [kind] : q ? (["chats", "projects", "agents", "go", "messages"] as const) : (["go"] as const)
    return shown.map((id) => [id, lists[id]().slice(0, kind !== "all" ? ALONE : id === "go" ? undefined : TOGETHER)] as const).filter(([, items]) => items.length > 0)
  }, [q, kind, chats, projects, agents, hits])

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
      {/* biome-ignore lint/a11y/useSemanticElements: a `fieldset` brings form styling and sizing; this only names the chips. */}
      <div role="group" aria-label={m("kinds")} className="flex flex-none gap-1 overflow-x-auto px-3 pt-3 pb-1 [scrollbar-width:none]" onMouseDown={(e) => e.preventDefault() /* typing goes on */}>
        {KINDS.map((id) => <FilterChip key={id} className="flex-none" label={names[id]} selected={id === kind} onPress={() => (setKind(id), setSelected(0))} />)}
      </div>
      <FadeScroll box={list} bar={false} className="max-h-[min(23.5rem,calc(var(--dialog-room)-7.5rem+2px))]">
      <div id="palette-list" role="listbox" aria-label={t("palette.label")} className="p-2">
        {flat.length === 0 && <p className="m-0 px-3 py-2 text-small text-fg-muted">{kind === "messages" && !searchesMessages(q) ? m("type") : t("palette.empty")}</p>}
        {groups.map(([id, items]) => (
          // biome-ignore lint/a11y/useSemanticElements: a `fieldset` brings form styling and sizing; this only names a group of options inside the listbox.
          <div key={id} role="group" aria-label={names[id]}>
            {q && kind === "all" && <div className="px-2.5 pt-3 pb-1 text-label text-fg-muted" aria-hidden>{names[id]}</div>}
            {items.map((e) => {
              const at = ++index
              const Icon = e.icon
              const [before, found, after] = around(e.label, q)
              return (
                // biome-ignore lint/a11y/useKeyWithClickEvents: options are chosen from the combobox input (arrows and Enter, aria-activedescendant); the click is for the pointer.
                // biome-ignore lint/a11y/useFocusableInteractive: focus stays on the combobox input, which points at the active option with aria-activedescendant.
                <div key={`${id}-${at}`} id={`palette-option-${at}`} role="option" aria-selected={at === selected} className="flex min-h-(--control-h) cursor-default items-center gap-2.5 rounded-inset px-2.5 py-1.5 text-fg-secondary aria-selected:bg-control aria-selected:text-fg" onMouseMove={() => setSelected(at)} onClick={() => confirm(at)}>
                  <Icon size={18} className="shrink-0 text-fg-muted" aria-hidden />
                  <RowText>
                    <RowTitle>{before}{found && <mark className="bg-transparent font-semibold text-fg">{found}</mark>}{after}</RowTitle>
                    {e.hint && <RowDetail>{e.hint}</RowDetail>}
                  </RowText>
                </div>
              )
            })}
          </div>
        ))}
      </div>
      </FadeScroll>
    </Dialog>
  )
}
