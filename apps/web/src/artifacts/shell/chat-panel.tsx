// The Conversa panel (spec 044 plan 3.6): the chat about this artifact beside it. The header picks the chat; the composer
// carries the artifact (and what is selected) to the turn as structured context, shown as chips; under the header, the
// card of what the agent's latest run changed with "Desfazer tudo".
import type { ArtifactMeta, SelectionContext } from "@zorel/client"
import { Button, EmptyState, IconButton, Menu } from "@zorel/ui"
import { ChevronDown, X } from "lucide-react"
import { useMemo } from "react"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import { chatTitle } from "../../screens/chat/model/labels"
import { ChatScreen } from "../../screens/chat/chat-screen"
import { ChangeCard } from "./change-card"
import { m } from "./chat-panel-messages"
import { useArtifactChat } from "./use-artifact-chat"
import "./chat-panel.css"

export interface ChatPanelProps {
  artifact: ArtifactMeta
  selection: SelectionContext | null
  close: () => void
  clearSelection?: () => void
}

const NEW = "new"
const MORE = 20 // other readable chats offered after the artifact's own

export function ChatPanel({ artifact, selection, close, clearSelection }: ChatPanelProps) {
  const { chatId, chats, used, pick, start, failed, ready } = useArtifactChat(artifact)
  const versions = useResource(() => engine.artifacts.versions(artifact.id), ["artifacts"]).state

  // What each message carries: the selection, or the artifact as a whole when nothing is selected.
  const context = useMemo<SelectionContext>(() => selection ?? { artifactId: artifact.id, kind: artifact.kind, version: artifact.currentVersion, label: artifact.title.slice(0, 200) }, [selection, artifact])

  // The artifact's own chats first (last used first), then the artifact's origin, then the most recent others.
  const items = useMemo(() => {
    const rank = new Map(used.map((u, i) => [u.chatId, i]))
    const mine = chats.filter((c) => rank.has(c.id) || c.id === artifact.chatId).sort((a, b) => (rank.get(a.id) ?? 99) - (rank.get(b.id) ?? 99))
    const others = chats.filter((c) => !mine.includes(c)).slice(0, MORE)
    return [{ id: NEW, label: m("newChat") }, ...[...mine, ...others].map((c) => ({ id: c.id, label: chatTitle(c), checked: c.id === chatId }))]
  }, [chats, used, artifact.chatId, chatId])
  const current = chats.find((c) => c.id === chatId)

  const chips = (
    <span className="acp-chips">
      <span className="acp-chip" title={artifact.title}>{artifact.title}</span>
      {selection && (
        <span className="acp-chip acp-chip-selection">
          <span className="acp-chip-text">{selection.label || m("selection")}</span>
          {clearSelection && <IconButton icon={X} label={m("clearSelection")} onPress={clearSelection} />}
        </span>
      )}
    </span>
  )

  return (
    <aside className="acp" aria-label={m("panel", { title: artifact.title })}>
      <header className="acp-head">
        <Menu
          trigger={<Button variant="ghost" size="sm">{current ? chatTitle(current) : m("pickNone")}<ChevronDown size={14} aria-hidden /></Button>}
          items={items}
          onAction={(id) => (id === NEW ? void start() : pick(id))}
        />
        <IconButton icon={X} label={m("close")} onPress={close} />
      </header>
      {versions.kind === "ready" && <ChangeCard artifact={artifact} versions={versions.data} />}
      <div className="acp-body">
        {chatId ? (
          <ChatScreen key={chatId} chatId={chatId} embedded bar={chips} artifact={context} />
        ) : ready ? (
          <EmptyState scene="chat" compact title={m("emptyTitle")} hint={failed ? m("newFailed") : m("emptyHint")} action={<Button size="sm" onPress={() => void start()}>{m("start")}</Button>} />
        ) : null}
      </div>
    </aside>
  )
}
