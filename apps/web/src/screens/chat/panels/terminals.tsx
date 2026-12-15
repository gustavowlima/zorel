// The Terminal tab (apps/desktop/src/screens/chat/side/terminals.rs; the web's TerminalPanel): the chat's shells as tabs,
// each tab one to four panes side by side or stacked. The chat's shells are one list in tab order, so the list is the
// layout. Shells live on the engine: closing the panel only detaches them, and opening the chat again lists the engine's
// shells and brings the tabs back in the layout remembered per chat. Closing a pane or a tab ends its shells, asking first
// when something still runs in one. Run a script opens a tab labelled with the script; Servers lists what runs from the
// folder, opens one in the Browser, or stops it.
import { engine } from "../../../engine"
import { t } from "@zorel/i18n"
import { IconButton, Menu, cx } from "@zorel/ui"
import { ColumnLeft, Pin, Play, Plus, RowBelow, Server, TerminalWindow, Close } from "@zorel/icons"
import { useCallback, useEffect, useRef, useState } from "react"
import { ShellPane } from "../../terminal/shell"
import type { Attach } from "../../terminal/terminal-connection"
import { dropShellPin, restore, setLayout, shellPinned, toggleShellPin, updateMemory, useMemory, type Split, type TabLayout } from "./memory"
import { Choice, ContextMenu } from "./overlays"
import type { LocalServer, Script } from "./types"
import { Loading } from "../../../components/loaded"
import { TabChip, TabLabel, Text } from "./ui"

/** Most panes one tab holds. */
const MAX_PANES = 4
const SPLIT: Record<Split, string> = { row: "flex-row", col: "flex-col" }

interface ShellModel {
  key: string
  tab: number
  split: Split
  label: string | null
  attach: Attach
  session: string | null
  n: number
  ended: boolean
}

/** The tab a new shell lands in next to the others: one past the highest id (ids only need to be distinct). */
const nextTab = (tabs: readonly number[]) => (tabs.length === 0 ? 0 : Math.max(...tabs) + 1)

/** The layout to remember: which sessions share a tab, and how it splits (shells not attached yet are left out). */
function layoutOf(shells: readonly ShellModel[]): TabLayout[] {
  const tabs = new Map<number, TabLayout>()
  for (const shell of shells) {
    if (!shell.session) continue
    const tab = tabs.get(shell.tab)
    if (tab) tab.sessions.push(shell.session)
    else tabs.set(shell.tab, { split: shell.split, sessions: [shell.session] })
  }
  return [...tabs.values()]
}

let counter = 0
const makeShell = (tab: number, split: Split, label: string | null, attach: Attach, n = 0): ShellModel => ({ key: `shell-${++counter}`, tab, split, label, attach, session: attach.kind === "session" ? attach.id : null, n, ended: false })

interface TerminalsTabProps {
  chatId: string
  onAddToChat: (text: string) => void
  /** A server's port was chosen: show it in the Browser tab. */
  onOpenPage: (url: string) => void
  /** "Open in Terminal" on a worktree: a new tab whose shell starts in that agent's worktree (`seq` makes each ask new). */
  worktree: { agentId: string; seq: number } | null
  /** A pinned shell was pressed in the title row: its tab comes to the front. */
  show: { session: string; seq: number } | null
}

export function TerminalsTab({ chatId, onAddToChat, onOpenPage, worktree, show }: TerminalsTabProps) {
  const memory = useMemory()
  const [shells, setShells] = useState<ShellModel[]>([])
  const [at, setAt] = useState(0)
  const [ready, setReady] = useState(false)
  const [scripts, setScripts] = useState<readonly Script[]>([])
  const [servers, setServers] = useState<readonly LocalServer[]>([])
  const [ask, setAsk] = useState<React.ReactNode>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; tab: number } | null>(null)
  const kills = useRef(new Map<string, () => void>())
  const shellsRef = useRef(shells)
  shellsRef.current = shells

  const tabIds = (list: readonly ShellModel[]) => [...new Set(list.map((s) => s.tab))]
  const active = shells[at] ?? shells[0]
  const activeTab = active?.tab
  const panesOf = (tab: number) => shells.filter((s) => s.tab === tab)

  // The tabs as they are are remembered: the next open brings them back.
  useEffect(() => {
    if (ready) updateMemory((w) => setLayout(w, chatId, layoutOf(shells)))
  }, [shells, ready, chatId])

  // The Terminal tab opened: the engine's shells come into the tabs, and the menus' lists are read.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the engine's shells are read when the tab opens or the chat changes, not when the remembered layouts change.
  useEffect(() => {
    let live = true
    const settle = <T,>(p: Promise<T>) => p.then((v) => v, (e: unknown) => (console.warn("terminal lists", e), undefined)) // each read on its own
    void Promise.all([settle(engine.panels.terminals(chatId)), settle(engine.panels.scripts(chatId)), settle(engine.panels.servers(chatId))]).then(([listed, sc, sv]) => {
      if (!live) return
      if (sc) setScripts(sc)
      if (sv) setServers(sv)
      const alive = (listed ?? []).map((row) => row.id)
      const label = (id: string) => listed?.find((row) => row.id === id)?.label ?? null
      const number = (id: string) => listed?.find((row) => row.id === id)?.n ?? 0
      setShells((current) => {
        if (current.length > 0) {
          // Only the shells this chat does not show yet are added, each as a tab of its own.
          const known = current.map((s) => s.session)
          const added = alive.filter((id) => !known.includes(id))
          let next = [...current]
          for (const id of added) next = [...next, makeShell(nextTab(tabIds(next)), "row", label(id), { kind: "session", id }, number(id))]
          return next
        }
        let next: ShellModel[] = []
        for (const tab of restore(memory.layouts[chatId] ?? [], alive)) {
          const id = nextTab(tabIds(next))
          for (const session of tab.sessions) next = [...next, makeShell(id, tab.split, label(session), { kind: "session", id: session }, number(session))]
        }
        return next.length > 0 ? next : [makeShell(0, "row", null, { kind: "new" })]
      })
      setReady(true)
    })
    return () => {
      live = false
    }
  }, [chatId])

  const patch = useCallback((key: string, change: Partial<ShellModel>) => setShells((all) => all.map((s) => (s.key === key ? { ...s, ...change } : s))), [])

  const addTab = (script: string | null = null, attach?: Attach) => {
    const all = shellsRef.current
    setShells([...all, makeShell(nextTab(tabIds(all)), "row", script, attach ?? (script ? { kind: "run", script } : { kind: "new" }))])
    setAt(all.length)
  }
  // A worktree's terminal asked for from the Worktrees tab; a pinned shell asked to show.
  const lastWorktree = useRef(0)
  // biome-ignore lint/correctness/useExhaustiveDependencies: `addTab` is re-created each render; the effect runs only for a new worktree request or when the panel is ready.
  useEffect(() => {
    if (!worktree || worktree.seq === lastWorktree.current || !ready) return
    lastWorktree.current = worktree.seq
    addTab(null, { kind: "worktree", agentId: worktree.agentId })
  }, [worktree, ready])
  const lastShow = useRef(0)
  // biome-ignore lint/correctness/useExhaustiveDependencies: `shells` re-runs the effect so a show request waits for its shell to appear; the effect reads shells through a ref.
  useEffect(() => {
    if (!show || show.seq === lastShow.current) return
    const i = shellsRef.current.findIndex((s) => s.session === show.session)
    if (i >= 0) {
      lastShow.current = show.seq
      setAt(i)
    }
  }, [show, shells])

  const split = (how: Split) => {
    if (activeTab === undefined || panesOf(activeTab).length >= MAX_PANES) return
    const all = shellsRef.current
    const last = all.map((s) => s.tab).lastIndexOf(activeTab)
    const next = all.map((s) => (s.tab === activeTab ? { ...s, split: how } : s))
    next.splice(last + 1, 0, makeShell(activeTab, how, null, { kind: "new" }))
    setShells(next)
    setAt(last + 1)
  }

  const drop = (gone: ShellModel[]) => {
    for (const shell of gone) {
      // The socket's kill covers a shell not attached yet; the engine's close covers one that is.
      kills.current.get(shell.key)?.()
      kills.current.delete(shell.key)
      if (shell.session) {
        engine.panels.closeTerminal(chatId, shell.session).catch((e: unknown) => console.warn("close terminal", e))
        updateMemory((w) => dropShellPin(w, chatId, shell.session as string))
      }
    }
    const rest = shells.filter((s) => !gone.includes(s))
    if (rest.length === 0) return setShells([makeShell(nextTab([]), "row", null, { kind: "new" })]), setAt(0)
    setShells(rest)
    setAt(Math.min(at, rest.length - 1))
  }
  // The shells that are running something are asked about first (the engine says which).
  const close = async (gone: ShellModel[]) => {
    const ids = gone.filter((s) => !s.ended && s.session).map((s) => s.session as string)
    if (ids.length === 0) return drop(gone)
    let busy = false
    try {
      busy = (await engine.panels.terminals(chatId)).some((row) => row.busy && ids.includes(row.id))
    } catch (e) {
      console.warn("terminals", e)
    }
    if (!busy) return drop(gone)
    setAsk(
      <Choice
        title={t("workspace.closeBusyTitle")}
        body={t("workspace.closeBusyBody")}
        onClose={() => setAsk(null)}
        answers={[
          { label: t("workspace.closeBusyAction"), variant: "danger", run: () => drop(gone) },
          { label: t("common.cancel"), variant: "ghost" }
        ]}
      />
    )
  }
  const stopServer = (pid: number) => engine.panels.stopServer(chatId, pid).then(() => engine.panels.servers(chatId).then(setServers), (e: unknown) => console.warn("stop server", e))

  if (!ready) return <Loading />
  const tabs = tabIds(shells)
  const closable = tabs.length > 1 || shells.every((s) => s.ended)
  const nameOf = (tab: number, index: number) => {
    const first = panesOf(tab)[0]
    return first?.label ?? t("workspace.shell", { n: first && first.n > 0 ? first.n : index + 1 })
  }
  const pin = (tab: number, index: number) => {
    const session = panesOf(tab)[0]?.session
    if (session) updateMemory((w) => toggleShellPin(w, chatId, { session, label: nameOf(tab, index) }))
  }
  const panes = activeTab === undefined ? 0 : panesOf(activeTab).length

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-none items-center gap-1 border-b border-border px-2 py-1.5">
        <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto" role="tablist" aria-label={t("workspace.terminal")}>
          {tabs.map((tab, index) => {
            const group = panesOf(tab)
            const name = nameOf(tab, index)
            const session = group[0]?.session
            const pinned = session ? shellPinned(memory, chatId, session) : false
            const ended = group.every((s) => s.ended)
            return (
              <TabChip key={tab} selected={tab === activeTab} ended={ended} onContextMenu={(e) => (e.preventDefault(), setMenu({ x: e.clientX, y: e.clientY, tab }))}>
                <TabLabel role="tab" aria-selected={tab === activeTab} onClick={() => setAt(shells.findIndex((s) => s.tab === tab))}>
                  <TerminalWindow size={16} aria-hidden />
                  {group[0]?.label && <Play size={16} aria-hidden />}
                  <span className="min-w-0 truncate">{name}</span>
                  {group.length > 1 && <Text as="span">· {group.length}</Text>}
                  {pinned && <Pin size={16} role="img" aria-label={t("workspace.pinned")} />}
                </TabLabel>
                {closable && <IconButton className="size-6" icon={Close} label={t("workspace.closeShellNamed", { name })} onPress={() => void close(group)} />}
              </TabChip>
            )
          })}
        </div>
        {panes < MAX_PANES && activeTab !== undefined && (
          <>
            <IconButton icon={ColumnLeft} label={t("workspace.splitRight")} onPress={() => split("row")} />
            <IconButton icon={RowBelow} label={t("workspace.splitDown")} onPress={() => split("col")} />
          </>
        )}
        {scripts.length > 0 && (
          <Menu trigger={<IconButton icon={Play} label={t("workspace.runScript")} />} items={scripts.map((s) => ({ id: s.name, label: s.name }))} onAction={(name) => addTab(name)} />
        )}
        <Menu
          trigger={<IconButton icon={Server} label={t("workspace.servers")} />}
          items={
            servers.length === 0
              ? [{ id: "none", label: t("workspace.noServers"), disabled: true }]
              : servers.flatMap((server) => [
                  ...server.ports.map((port) => ({ id: `open:${port}`, label: `localhost:${port}` })),
                  { id: `stop:${server.pid}`, label: `${t("workspace.stopServer")} · ${server.command}`, danger: true }
                ])
          }
          onAction={(id) => (id.startsWith("open:") ? onOpenPage(`http://localhost:${id.slice(5)}`) : id.startsWith("stop:") ? void stopServer(Number(id.slice(5))) : undefined)}
        />
        <IconButton icon={Plus} label={t("workspace.newShell")} onPress={() => addTab()} />
      </div>
      <div className="relative min-h-0 flex-1">
        {tabs.map((tab) => {
          const group = panesOf(tab)
          return (
            <div key={tab} className={cx("flex h-full bg-code [&[hidden]]:hidden", SPLIT[group[0]?.split ?? "row"])} hidden={tab !== activeTab}>
              {group.map((shell, i) => (
                <div key={shell.key} className={cx("flex min-h-0 min-w-0 flex-1 flex-col border border-transparent", i > 0 && "border-border", shell.key === active?.key && "border-border-strong")}>
                  {group.length > 1 && (
                    <div className="flex flex-none justify-end">
                      <IconButton icon={Close} label={t("workspace.closePane", { n: i + 1 })} onPress={() => void close([shell])} />
                    </div>
                  )}
                  <ShellPane
                    chatId={chatId}
                    attach={shell.attach}
                    active={shell.key === active?.key && tab === activeTab}
                    onAttached={(session, n) => patch(shell.key, { session, n })}
                    onEnded={() => patch(shell.key, { ended: true })}
                    onAddToChat={onAddToChat}
                    onKill={(kill) => kills.current.set(shell.key, kill)}
                    onFocus={() => setAt(shells.findIndex((s) => s.key === shell.key))}
                  />
                </div>
              ))}
            </div>
          )
        })}
      </div>
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          label={t("workspace.terminal")}
          onClose={() => setMenu(null)}
          items={[
            ...(panesOf(menu.tab)[0]?.session
              ? [{ id: "pin", label: shellPinned(memory, chatId, panesOf(menu.tab)[0]?.session ?? "") ? t("workspace.unpin") : t("workspace.pin"), run: () => pin(menu.tab, tabs.indexOf(menu.tab)) }]
              : []),
            ...(closable ? [{ id: "close", label: t("workspace.closeShellNamed", { name: nameOf(menu.tab, tabs.indexOf(menu.tab)) }), run: () => void close(panesOf(menu.tab)) }] : [])
          ]}
        />
      )}
      {ask}
    </div>
  )
}

