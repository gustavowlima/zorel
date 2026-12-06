// The frame around every artifact (plan 3.2, 3.5): header, body, history drawer, banner for an old version, share dialog and
// the header menus. It owns everything around the editor; the body is an editor or a viewer (artifact-body.tsx).
import type { ArtifactMeta, SelectionContext } from "@zorel/client"
import { formatTime } from "@zorel/i18n"
import { Banner, ContextMenu, type Participant } from "@zorel/ui"
import { lazy, Suspense, useMemo, useState, type ReactNode } from "react"
import { useNavigate } from "react-router"
import { Failed, Loading } from "../../components/loaded"
import { engine } from "../../engine"
import { paths } from "../../shell/navigation"
import { useResource } from "../../state/resource"
import { ArtifactBody } from "./artifact-body"
import { downloadArtifact } from "./bytes"
import { agentAvatarMenu } from "./menus"
import { m } from "./messages"
import { ShareDialog } from "./share-dialog"
import { ShellHeader } from "./shell-header"
import { useWho } from "./use-who"
import { viewerName } from "./use-source"
import { VersionDrawer } from "./version-drawer"
import "./artifact-shell.css"

interface Props {
  id: string
  /** "page": its own route; "panel": beside the list, with Expand and Close. */
  mode: "page" | "panel"
  onBack?: () => void
  onExpand?: () => void
  onClose?: () => void
  /** Replaces the Conversa panel (tests); the default is `ChatPanel`. */
  chatPanel?: (context: { artifact: ArtifactMeta; selection: SelectionContext | null; close: () => void; clearSelection: () => void }) => ReactNode
}

const ARTIFACTS = "/artifacts"
// The chat screen is big and only needed once the panel opens: its own chunk.
const ChatPanel = lazy(() => import("./chat-panel").then((mod) => ({ default: mod.ChatPanel })))

function Frame({ artifact, mode, onBack, onExpand, onClose, chatPanel = (c) => <Suspense fallback={<Loading />}><ChatPanel {...c} /></Suspense> }: Props & { artifact: ArtifactMeta }) {
  const navigate = useNavigate()
  const who = useWho()
  const versions = useResource(() => engine.artifacts.versions(artifact.id), ["artifacts"])
  const share = useResource(() => engine.artifacts.share(artifact.id), ["artifacts"])
  const [history, setHistory] = useState(false)
  const [viewing, setViewing] = useState<number | null>(null)
  const [sharing, setSharing] = useState(false)
  const [chat, setChat] = useState(false)
  const [selection, setSelection] = useState<SelectionContext | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const list = versions.state.kind === "ready" ? versions.state.data : []
  const shown = list.find((v) => v.n === viewing)

  const here = useMemo(() => {
    const rows = share.state.kind === "ready" ? share.state.data.rows : []
    const others = rows.filter((r) => !(r.subject === artifact.ownerType && r.id === artifact.ownerId)).map((r) => ({ kind: r.subject, ...who.find(r.subject, r.id) }))
    return [{ kind: artifact.ownerType, ...who.find(artifact.ownerType, artifact.ownerId) }, ...others]
  }, [artifact.ownerType, artifact.ownerId, share.state, who])
  const participants: Participant[] = here.map((p) => ({ kind: p.kind, name: p.name, color: p.color }))
  const agentsHere = here.filter((p) => p.kind === "agent")

  const run = (work: Promise<unknown>) => void work.catch(() => undefined)
  const act = (id: string) => {
    if (id === "history") setHistory(true)
    else if (id === "share") setSharing(true)
    else if (id === "copy") run(engine.artifacts.copyVersion(artifact.id, artifact.currentVersion, m("copyOf", { title: artifact.title })))
    else if (id === "as-sheet") run(engine.artifacts.openAsSheet(artifact.id).then((made) => navigate(`${ARTIFACTS}/${made.id}`)))
    else if (id === "download") run(downloadArtifact(artifact.id, viewerName(artifact), "application/octet-stream"))
    else if (id === "trash") run(engine.artifacts.trash(artifact.id).then(() => (mode === "page" ? navigate(ARTIFACTS) : onClose?.())))
  }

  return (
    <section className="ash" aria-label={artifact.title}>
      <ShellHeader
        artifact={artifact}
        mode={mode}
        participants={participants}
        onBack={onBack}
        onExpand={onExpand}
        onClose={onClose}
        onShare={() => setSharing(true)}
        onAvatars={(x, y) => agentsHere.length > 0 && setMenu({ x, y })}
        onChat={() => setChat(!chat)}
        chatOpen={chat}
        onMenu={act}
      />
      {shown && (
        <Banner action={m("backToCurrent")} onAction={() => setViewing(null)} tone="info">
          {m("oldVersion", { time: formatTime(shown.createdAt) })}
        </Banner>
      )}
      <div className="ash-main">
        <div className="ash-body">
          <ArtifactBody artifact={artifact} versions={list} viewing={viewing} onSelection={setSelection} onAsk={() => setChat(true)} />
        </div>
        {history && <VersionDrawer artifact={artifact} versions={list} selected={viewing} whoOf={who.find} onSelect={setViewing} onClose={() => { setHistory(false); setViewing(null) }} onDone={() => setViewing(null)} />}
        {chat && chatPanel({ artifact, selection, close: () => setChat(false), clearSelection: () => setSelection(null) })}
      </div>
      {sharing && <ShareDialog artifact={artifact} onClose={() => setSharing(false)} />}
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          label={m("menuAgents")}
          entries={agentAvatarMenu(agentsHere)}
          onAction={(id) => navigate(paths.agent(id.slice("agent:".length)))}
          onClose={() => setMenu(null)}
        />
      )}
    </section>
  )
}

export function ArtifactShell(props: Props) {
  const { state, reload } = useResource(() => engine.artifacts.get(props.id), ["artifacts"])
  if (state.kind === "loading") return <Loading />
  if (state.kind === "failed") return <Failed onRetry={reload} detail={state.message} />
  return <Frame {...props} artifact={state.data} />
}
