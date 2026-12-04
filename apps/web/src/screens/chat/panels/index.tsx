// The chat's side panel (apps/desktop/src/screens/chat/side.rs), beside the conversation: its tabs (only those opened; +
// opens more, × closes one, closing the last closes the panel), a left edge that drags (or takes the arrow keys) to change
// its width, 360 to what leaves the conversation its room, kept on this computer, and the open tab's body. Right-click a
// tab to pin it to the chat's title row (<PinnedTabs>). The chat-core screen renders <Panels> beside the transcript while
// the panel is open, <ChatProcesses> and <MemberPicker> in its header and <PinnedTabs> in its title row.
//
// Opened tabs stay mounted (hidden) while the chat is open, so a shell, a browser or an unsaved file survives a switch.
import { engine } from "../../../engine"
import { t } from "@zorel/i18n"
import { Button, EmptyState, IconButton, Menu } from "@zorel/ui"
import { FileDiff, GitBranch, GitPullRequest, Folder, Globe, PanelRight, Pin, Plus, SquareTerminal, Users, X, type LucideIcon } from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"
import { read, write } from "../../../platform/local-store"
import { useResource } from "../../../state/resource"
import { BrowserPanel } from "../../browser/browser-panel"
import { ChangesTab, type ChangesFocus } from "./changes"
import { MembersTab, WorktreesTab } from "./channel"
import { useChatContext } from "./context"
import { FilesTab } from "./files"
import { GitTab } from "./git"
import { dropShellPin, toggleSidePin, sidePinned, updateMemory, useMemory } from "./memory"
import { ContextMenu } from "./overlays"
import { Splitter } from "./splitter"
import { afterClose, ALL_TABS, DEFAULT_WIDTH, MIN_WIDTH, offered, sideMax, type Tab } from "./tabs"
import { TerminalsTab } from "./terminals"
import type { ChangedTurn } from "./types"
import { Failed, Loading } from "../../../components/loaded"
import "./panels.css"

export { ChatProcesses } from "./processes"
export { MemberPicker } from "./members"
export { useChatContext } from "./context"
export type { ChangedTurn } from "./types"

const ICONS: Record<Tab, LucideIcon> = { changes: FileDiff, git: GitPullRequest, files: Folder, browser: Globe, terminal: SquareTerminal, worktrees: GitBranch, members: Users }
const LABELS: Record<Tab, () => string> = {
  changes: () => t("workspace.changes"),
  git: () => t("git.pullRequest"),
  files: () => t("workspace.files"),
  browser: () => t("browser.agents"),
  terminal: () => t("workspace.terminal"),
  worktrees: () => t("worktrees.tab"),
  members: () => t("channel.panel.title")
}
const WIDTH_KEY = "zorel.sidePanelWidth"

function storedWidth(): number {
  const width = Number(read(WIDTH_KEY))
  return width >= MIN_WIDTH ? width : DEFAULT_WIDTH
}

/** What the chat asks of the panel from outside (each ask carries a new `seq`). */
export type PanelRequest =
  | { seq: number; kind: "tab"; tab: Tab }
  /** "View" on a reply's changes: Changes on that turn (and file). */
  | { seq: number; kind: "turn"; turn: string; path?: string }
  /** A server or a Run's page: the Browser tab opens it as a new tab. */
  | { seq: number; kind: "page"; url: string }
  /** An agent's browser from a reply's card. */
  | { seq: number; kind: "browser"; owner: string; full: boolean }
  /** A pinned shell pressed in the title row. */
  | { seq: number; kind: "shell"; session: string }

interface PanelsProps {
  chatId: string
  /** The replies that changed files (the Changes tab, and "Show changes" on a file). */
  turns: readonly ChangedTurn[]
  /** The agent running in the chat now (a worktree it works in reads as Working). */
  workingAgentId?: string | null
  /** The message box receives a paragraph (a diff comment, a path, a terminal selection). */
  onAddToChat: (text: string) => void
  onClose: () => void
  /** A browser opened only to show an agent's full screen: leaving it closes the panel again. */
  onBrowserFullExit?: () => void
  request?: PanelRequest | null
  /** The width the window gives panel and conversation together (default: the window's). */
  room?: number
}

export function Panels({ chatId, turns, workingAgentId = null, onAddToChat, onClose, onBrowserFullExit, request, room }: PanelsProps) {
  const ctx = useChatContext(chatId)
  const memory = useMemory()
  const [tabs, setTabs] = useState<Tab[]>([])
  const [current, setCurrent] = useState<Tab | undefined>()
  const [width, setWidth] = useState(storedWidth)
  const [focus, setFocus] = useState<ChangesFocus | null>(null)
  const [only, setOnly] = useState<string | null>(null)
  const [newBranch, setNewBranch] = useState<boolean | null>(null)
  const [filesVersion, setFilesVersion] = useState(0)
  const [terminalWorktree, setTerminalWorktree] = useState<{ agentId: string; seq: number } | null>(null)
  const [terminalShow, setTerminalShow] = useState<{ session: string; seq: number } | null>(null)
  const [browserOpen, setBrowserOpen] = useState<{ url: string; seq: number } | null>(null)
  const [browserFocus, setBrowserFocus] = useState<{ owner: string; full: boolean; seq: number } | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; tab: Tab } | null>(null)
  const seq = useRef(0)
  const next = () => ++seq.current

  const data = ctx.state.kind === "ready" ? ctx.state.data : undefined
  const folder = data?.folder ?? null
  const git = useResource(() => (folder ? engine.panels.gitStatus(chatId) : Promise.reject(new Error("no folder"))), ["chats"])
  const gitState = git.state.kind === "ready" ? git.state.data : undefined
  const at = { folder: folder !== null, repo: gitState?.repo ?? false, edited: turns.length > 0, team: data?.team ?? false }
  const max = sideMax(room ?? window.innerWidth)
  const wide = Math.min(Math.max(width, MIN_WIDTH), max)

  const open = useCallback((tab: Tab) => {
    setTabs((all) => (all.includes(tab) ? all : [...all, tab]))
    setCurrent(tab)
    // Git is read fresh each time it's shown (a shell or an agent may have committed meanwhile).
    if (tab === "git") git.reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const close = (tab: Tab) => {
    const after = afterClose(tabs, tab)
    setTabs(after.tabs)
    setCurrent(after.current)
  }
  const changedByStep = () => {
    git.reload()
    ctx.reload()
    setFilesVersion((v) => v + 1)
  }

  useEffect(() => {
    if (!request) return
    if (request.kind === "tab") open(request.tab)
    else if (request.kind === "turn") {
      open("changes")
      setFocus({ turn: request.turn, path: request.path ?? null })
    } else if (request.kind === "page") {
      open("browser")
      setBrowserOpen({ url: request.url, seq: next() })
    } else if (request.kind === "browser") {
      open("browser")
      setBrowserFocus({ owner: request.owner, full: request.full, seq: next() })
    } else {
      open("terminal")
      setTerminalShow({ session: request.session, seq: next() })
    }
  }, [request, open])

  const agentName = (id: string | null) => (id ? data?.agents.find((a) => a.id === id)?.name : undefined) ?? t("common.assistant")
  const agentLook = (id: string | null) => ({ color: id ? data?.agents.find((a) => a.id === id)?.color : null, position: Math.max(0, data?.agents.findIndex((a) => a.id === id) ?? 0) })

  const bodyOf = (tab: Tab) => {
    if (ctx.state.kind === "failed") return <Failed detail={t("common.loadFailedHint")} onRetry={ctx.reload} />
    if (!data) return <Loading />
    switch (tab) {
      case "changes":
        return (
          <ChangesBody chatId={chatId} turns={turns} focus={focus} onFocus={setFocus} only={only} onOnly={setOnly} gitBase={gitState?.base ?? null} onAddToChat={onAddToChat} enabled={at.repo} />
        )
      case "git":
        return <GitTab chatId={chatId} state={gitState} failed={git.state.kind === "failed"} chat={data.chat} onChanged={changedByStep} newBranch={newBranch} onNewBranch={setNewBranch} />
      case "files":
        return (
          <FilesTab
            chatId={chatId}
            projectId={data.chat?.projectId ?? null}
            folder={folder}
            local={!data.team}
            version={filesVersion}
            turns={turns}
            onAddToChat={onAddToChat}
            onShowChanges={(turn, path) => (open("changes"), setFocus({ turn, path }))}
          />
        )
      case "terminal":
        return <TerminalsTab chatId={chatId} onAddToChat={onAddToChat} onOpenPage={(url) => (open("browser"), setBrowserOpen({ url, seq: next() }))} worktree={terminalWorktree} show={terminalShow} />
      case "browser":
        return <BrowserPanel chatId={chatId} agentName={agentName} agentColor={agentLook} open={browserOpen} focus={browserFocus} onFullExit={onBrowserFullExit} />
      case "worktrees":
        return (
          <WorktreesTab
            chatId={chatId}
            ctx={data}
            gitBase={gitState?.base ?? null}
            workingAgentId={workingAgentId}
            onViewChanges={(agentId) => (setOnly(agentId), open("changes"))}
            onAskToResolve={onAddToChat}
            onOpenTerminal={(agentId) => (open("terminal"), setTerminalWorktree({ agentId, seq: next() }))}
            onOpenPr={() => open("git")}
            onNewWorktree={() => (setNewBranch(true), open("git"))}
            onChanged={changedByStep}
          />
        )
      case "members":
        return <MembersTab chatId={chatId} ctx={data} onChanged={ctx.reload} />
    }
  }

  const offeredTabs = ALL_TABS.filter((tab) => offered(tab, at))
  return (
    <aside className="pn-side" style={{ width: wide }} aria-label={t("workspace.panel")}>
      <Splitter
        label={t("workspace.resizePanel")}
        edge="left"
        value={wide}
        min={MIN_WIDTH}
        max={max}
        onChange={setWidth}
        onCommit={(value) => write(WIDTH_KEY, String(value))}
      />
      <header className="pn-side-head">
        <div className="pn-side-tabs" role="tablist" aria-label={t("workspace.panel")}>
          {tabs.map((tab) => {
            const Icon = ICONS[tab]
            const pinned = sidePinned(memory, tab)
            return (
              <span key={tab} className="pn-side-tab" data-selected={tab === current || undefined} onContextMenu={(e) => (e.preventDefault(), setMenu({ x: e.clientX, y: e.clientY, tab }))}>
                <button role="tab" aria-selected={tab === current} onClick={() => open(tab)}>
                  <Icon size={14} aria-hidden />
                  <span className="pn-truncate">{LABELS[tab]()}</span>
                  {tab === "changes" && <ChangesDelta turns={turns} />}
                  {pinned && <Pin size={12} role="img" aria-label={t("workspace.pinned")} />}
                </button>
                <IconButton icon={X} label={t("workspace.closeTab", { name: LABELS[tab]() })} onPress={() => close(tab)} />
              </span>
            )
          })}
        </div>
        {tabs.length > 0 && <Menu trigger={<IconButton icon={Plus} label={t("workspace.openTab")} />} items={offeredTabs.map((tab) => ({ id: tab, label: LABELS[tab]() }))} onAction={(id) => open(id as Tab)} />}
        <IconButton icon={X} label={t("workspace.closePanel")} onPress={onClose} />
      </header>
      <div className="pn-side-body">
        {current === undefined && (
          // No tab open: what can open, as a centred column of buttons.
          <div className="pn-launcher">
            <EmptyState
              icon={PanelRight}
              title={t("workspace.launcher")}
              action={
                <div className="pn-launch-list">
                  {offeredTabs.map((tab) => {
                    const Icon = ICONS[tab]
                    return (
                      <Button key={tab} className="pn-launch" onPress={() => open(tab)}>
                        <Icon size={16} aria-hidden /> {LABELS[tab]()}
                      </Button>
                    )
                  })}
                </div>
              }
            />
          </div>
        )}
        {tabs.map((tab) => (
          <div key={tab} className="pn-tab-body" hidden={tab !== current} data-scroll={tab === "files" || tab === "terminal" || tab === "browser" ? "own" : "panel"}>
            {bodyOf(tab)}
          </div>
        ))}
      </div>
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          label={t("workspace.panel")}
          onClose={() => setMenu(null)}
          items={[{ id: "pin", label: sidePinned(memory, menu.tab) ? t("workspace.unpin") : t("workspace.pin"), run: () => updateMemory((w) => toggleSidePin(w, menu.tab)) }]}
        />
      )}
    </aside>
  )
}

/** The Changes tab: worktrees (for its picker) are read when the chat is a git folder. */
function ChangesBody({ chatId, enabled, ...rest }: { chatId: string; enabled: boolean } & Omit<React.ComponentProps<typeof ChangesTab>, "worktrees">) {
  const list = useResource(() => (enabled ? engine.panels.worktrees(chatId) : Promise.resolve([])), ["chats"])
  return <ChangesTab {...rest} worktrees={list.state.kind === "ready" ? list.state.data : []} />
}

function ChangesDelta({ turns }: { turns: readonly ChangedTurn[] }) {
  const live = turns.filter((turn) => turn.revertedAt === null)
  const added = live.reduce((sum, turn) => sum + turn.changes.reduce((s, c) => s + c.added, 0), 0)
  const removed = live.reduce((sum, turn) => sum + turn.changes.reduce((s, c) => s + c.removed, 0), 0)
  if (added + removed === 0) return null
  return (
    <span className="pn-delta">
      <span className="pn-add">+{Math.round(added)}</span>
      <span className="pn-del">−{Math.round(removed)}</span>
    </span>
  )
}

/** What was pinned from the side panel, beside the chat's title: tabs, the Git branch pill, shells. */
function PinnedTabs({ chatId, onOpenTab, onShowShell }: { chatId: string; onOpenTab: (tab: Tab) => void; onShowShell: (session: string) => void }) {
  const memory = useMemory()
  const git = useResource(() => engine.panels.gitStatus(chatId), ["chats"])
  const status = git.state.kind === "ready" ? git.state.data : undefined
  const [menu, setMenu] = useState<{ x: number; y: number; unpin: () => void } | null>(null)
  const onMenu = (unpin: () => void) => (e: React.MouseEvent) => (e.preventDefault(), setMenu({ x: e.clientX, y: e.clientY, unpin }))
  return (
    <div className="pn-pinned">
      {memory.sidePins.map((tab) => {
        const Icon = ICONS[tab]
        const branch = tab === "git" && status?.repo ? status : undefined
        return (
          <Button key={tab} size="sm" variant="ghost" onContextMenu={onMenu(() => updateMemory((w) => toggleSidePin(w, tab)))} onPress={() => onOpenTab(tab)}>
            <Icon size={14} aria-hidden />
            {branch ? (
              <span aria-label={t("git.button", { branch: branch.branch ?? t("git.detached"), count: branch.files.length })}>
                {branch.branch ?? t("git.detached")}
                {branch.files.length > 0 && ` · ${branch.files.length}`}
                {branch.ahead > 0 && ` ↑${branch.ahead}`}
              </span>
            ) : (
              LABELS[tab]()
            )}
          </Button>
        )
      })}
      {(memory.shellPins[chatId] ?? []).map((pin) => (
        <Button key={pin.session} size="sm" variant="ghost" onContextMenu={onMenu(() => updateMemory((w) => dropShellPin(w, chatId, pin.session)))} onPress={() => onShowShell(pin.session)}>
          <SquareTerminal size={14} aria-hidden /> {pin.label}
        </Button>
      ))}
      {menu && <ContextMenu x={menu.x} y={menu.y} label={t("workspace.pin")} onClose={() => setMenu(null)} items={[{ id: "unpin", label: t("workspace.unpin"), run: menu.unpin }]} />}
    </div>
  )
}

