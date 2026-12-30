// The frame around every artifact (plan 3.2, 3.5): header, body, history drawer, banner for an old version, share dialog and
// the header menus. It owns everything around the editor; the body is an editor or a viewer (artifact-body.tsx).
import type { ArtifactMeta, SelectionContext } from "@zorel/client"
import { formatTime } from "@zorel/i18n"
import { Banner, CenterSpinner, ContextMenu, type Participant, Presence } from "@zorel/ui"
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { useNavigate } from "react-router"
import { Failed } from "../../components/loaded"
import { engine } from "../../engine"
import { paths } from "../../shell/navigation"
import { useResource } from "../../state/resource"
import { HeaderTools } from "../shared/header-tools"
import { ArtifactBody, isEditable } from "./artifact-body"
import { downloadArtifact, downloadSheet } from "./bytes"
import { ExportDialog } from "./export-dialog"
import { CommentsPanel } from "../comments/comments-panel"
import { DraftBox } from "../comments/draft-box"
import { CommentsProvider, useCommentsHost } from "../comments/use-comments"
import { menuIcon } from "../shared/menu-icons"
import { togglePagesOpen } from "../shared/pages-open"
import { CopyToast, useOpenCopy } from "./copy-toast"
import { agentAvatarMenu } from "./menus"
import { m } from "./messages"
import type { ArtifactFacts, EditorFocus } from "./types"
import { ShareDialog } from "./share-dialog"
import { ShellHeader } from "./shell-header"
import { useGoogleSheets } from "./use-google-sheets"
import { useWho } from "./use-who"
import { VersionDrawer } from "./version-drawer"
import "./artifact-shell.css"

interface Props {
  id: string
  /** "page": its own route; "panel": beside the list, with Expand and Close. */
  mode: "page" | "panel"
  onExpand?: () => void
  onClose?: () => void
  /** Where a deep link lands inside the editor. */
  focus?: EditorFocus | undefined
  /** Replaces the Conversa panel (tests); the default is `ChatPanel`. */
  chatPanel?: (context: { artifact: ArtifactMeta; selection: SelectionContext | null; close: () => void; clearSelection: () => void }) => ReactNode
}

const ARTIFACTS = "/artifacts"
// The chat screen is big and only needed once the panel opens: its own chunk.
const ChatPanel = lazy(() => import("./chat-panel").then((mod) => ({ default: mod.ChatPanel })))

function Frame({ artifact, mode, onExpand, onClose, focus, chatPanel = (c) => <Suspense fallback={<CenterSpinner label={m("loading")} />}><ChatPanel {...c} /></Suspense> }: Props & { artifact: ArtifactMeta }) {
  const navigate = useNavigate()
  const openCopy = useOpenCopy(artifact)
  const comments = useCommentsHost()
  const who = useWho()
  const versions = useResource(() => engine.artifacts.versions(artifact.id), ["artifacts"])
  const share = useResource(() => engine.artifacts.share(artifact.id), ["artifacts"])
  const [history, setHistory] = useState(false)
  const [tools, setTools] = useState<HTMLElement | null>(null)
  const [viewing, setViewing] = useState<number | null>(null)
  const [sharing, setSharing] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [chat, setChat] = useState(false)
  const [selection, setSelection] = useState<SelectionContext | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  useEffect(() => comments?.setFrozen(viewing !== null), [comments?.setFrozen, viewing]) // eslint-disable-line react-hooks/exhaustive-deps
  const list = versions.state.kind === "ready" ? versions.state.data : []
  const shown = list.find((v) => v.n === viewing)

  const here = useMemo(() => {
    const rows = share.state.kind === "ready" ? share.state.data.rows : []
    const others = rows.filter((r) => !(r.subject === artifact.ownerType && r.id === artifact.ownerId)).map((r) => ({ kind: r.subject, ...who.find(r.subject, r.id) }))
    return [{ kind: artifact.ownerType, ...who.find(artifact.ownerType, artifact.ownerId) }, ...others]
  }, [artifact.ownerType, artifact.ownerId, share.state, who])
  const participants: Participant[] = here.map((p) => ({ kind: p.kind, name: p.name, color: p.color }))
  const newest = list.reduce<(typeof list)[number] | undefined>((a, v) => (!a || v.n > a.n ? v : a), undefined)
  const facts: ArtifactFacts = {
    creator: who.find(artifact.ownerType, artifact.ownerId).name,
    lastEditor: newest ? who.find(newest.authorType, newest.authorId).name : undefined,
    createdAt: artifact.createdAt,
    updatedAt: artifact.updatedAt
  }
  // An editor has its own "Pedir ao agente" (dock or toolbar), so the header carries "Conversa" only where there is none: viewers, and people who may only read.
  const hasDock = isEditable(artifact.kind) && artifact.access === "edit"
  const agentsHere = here.filter((p) => p.kind === "agent")

  // One side panel at a time: comments, history and chat side by side squeeze the content away.
  const closeHistory = () => { setHistory(false); setViewing(null) }
  const openHistory = () => { setHistory(true); setChat(false); comments?.closePanel() }
  const openChat = (on: boolean) => { setChat(on); if (on) { closeHistory(); comments?.closePanel() } }
  // Comments also open from the content (a pin, a marked passage), so the others close on the panel itself.
  useEffect(() => { if (comments?.panelOpen) { closeHistory(); setChat(false) } }, [comments?.panelOpen])
  const run = (work: Promise<unknown>) => void work.catch((e: unknown) => console.error("artifact action:", e))
  // The tab the sheet editor shows, from the selection it reports ("Tab!A1:B2"); it outlives a selection the chat lets go.
  const openTab = useRef<string>(undefined)
  if (selection?.kind === "sheet") openTab.current = selection.target?.slice(0, selection.target.lastIndexOf("!"))
  const sheets = useGoogleSheets(artifact.id)
  const act = (id: string) => {
    if (id === "history") openHistory()
    else if (id === "share") setSharing(true)
    else if (id === "pages") togglePagesOpen()
    else if (id === "chat") openChat(!chat)
    else if (id === "copy") run(openCopy(artifact.currentVersion))
    else if (id === "as-sheet") run(engine.artifacts.openAsSheet(artifact.id).then((made) => navigate(`${ARTIFACTS}/${made.id}`)))
    else if (id === "download" && artifact.kind === "board") setExporting(true)
    else if (id === "download") run(downloadArtifact(artifact))
    else if (id === "google-sheets") sheets.send()
    else if (id === "download-xlsx") run(downloadSheet(artifact, "xlsx"))
    else if (id === "download-csv") run(downloadSheet(artifact, "csv", openTab.current))
    else if (id === "trash") run(engine.artifacts.trash(artifact.id).then(() => (mode === "page" ? navigate(ARTIFACTS) : onClose?.())))
  }

  // `ash` is the hook of artifact-shell.css (the side panels overlay in `panel` mode).

  return (
    <section className="ash group/ash relative flex h-full min-h-0 min-w-0 flex-col" data-mode={mode} aria-label={artifact.title}>
      <ShellHeader
        toolsRef={setTools}
        artifact={artifact}
        mode={mode}
        participants={participants}
        onList={() => (mode === "page" ? navigate(ARTIFACTS) : onClose?.())}
        onExpand={onExpand}
        onClose={onClose}
        onShare={() => setSharing(true)}
        onAvatars={(x, y) => agentsHere.length > 0 && setMenu({ x, y })}
        onChat={hasDock ? undefined : () => openChat(!chat)}
        chatOpen={chat}
        comments={comments ? { open: comments.panelOpen, count: comments.snapshot.counts.open, onToggle: comments.togglePanel } : undefined}
        onMenu={act}
      />
      {shown && (
        <Banner action={m("backToCurrent")} onAction={() => setViewing(null)} tone="info">
          {m("oldVersion", { time: formatTime(shown.createdAt) })}
        </Banner>
      )}
      <div className="@container/editor relative flex min-h-0 min-w-0 flex-1 overflow-x-clip">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto select-text">
          <HeaderTools.Provider value={tools}>
            <ArtifactBody artifact={artifact} facts={facts} focus={focus} versions={list} viewing={viewing} onSelection={setSelection} onAsk={(mode) => openChat(mode === "open" ? true : !chat)} chatOpen={chat} />
          </HeaderTools.Provider>
        </div>
        {comments?.draft && (
          <DraftBox
            host={comments}
            find={who.find}
            people={who.people}
            agents={who.agents}
            share={share.state.kind === "ready" ? share.state.data : undefined}
            ownerType={artifact.ownerType}
            ownerId={artifact.ownerId}
            onShare={artifact.access === "edit" ? () => setSharing(true) : undefined}
          />
        )}
        {comments && (
          <Presence show={comments.panelOpen}>
          <CommentsPanel
            host={comments}
            find={who.find}
            people={who.people}
            agents={who.agents}
            share={share.state.kind === "ready" ? share.state.data : undefined}
            ownerType={artifact.ownerType}
            ownerId={artifact.ownerId}
            onShare={artifact.access === "edit" ? () => setSharing(true) : undefined}
          />
          </Presence>
        )}
        <Presence show={history}>{history && <VersionDrawer artifact={artifact} versions={list} selected={viewing} whoOf={who.find} onSelect={setViewing} onClose={closeHistory} onDone={() => setViewing(null)} />}</Presence>
        <Presence show={chat}>{chat && chatPanel({ artifact, selection, close: () => setChat(false), clearSelection: () => setSelection(null) })}</Presence>
      </div>
      {mode === "page" && <CopyToast />}
      {sheets.overlays}
      {sharing && <ShareDialog artifact={artifact} onClose={() => setSharing(false)} />}
      {exporting && <ExportDialog artifact={artifact} onClose={() => setExporting(false)} />}
      {menu && (
        <ContextMenu
          at={menu}
          iconOf={menuIcon}
          label={m("menuAgents")}
          entries={agentAvatarMenu(agentsHere)}
          onAction={(id) => navigate(paths.agent(id.slice("agent:".length)))}
          onClose={() => setMenu(null)}
        />
      )}
    </section>
  )
}

/** Comments exist for the kinds that have an editor; the rest (pdf, image...) have none. */
function Commented(props: Props & { artifact: ArtifactMeta }) {
  const frame = <Frame {...props} />
  return isEditable(props.artifact.kind) ? <CommentsProvider artifact={props.artifact}>{frame}</CommentsProvider> : frame
}

export function ArtifactShell(props: Props) {
  const { state, reload } = useResource(() => engine.artifacts.get(props.id), ["artifacts"])
  if (state.kind === "loading") return <CenterSpinner label={m("loading")} />
  if (state.kind === "failed") return <Failed onRetry={reload} detail={state.message} />
  return <Commented {...props} artifact={state.data} />
}
