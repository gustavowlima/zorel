// The Conversa panel (spec 044 plan 3.6): the chat about this artifact beside it. The header picks the chat; the composer
// carries the artifact (and what is selected) to the turn as structured context, shown as chips; under the header, the
// card of what the agent's latest run changed with "Desfazer tudo".
import type { ArtifactMeta, SelectionContext } from "@zorel/client"
import { Button, EmptyRow, IconButton, Menu, SidePanel } from "@zorel/ui"
import { ChevronDown, CommentIcon, Plus, Close, Undo } from "@zorel/icons"
import { useMemo, useState } from "react"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import { chatTitle } from "../../screens/chat/model/labels"
import { ChatScreen } from "../../screens/chat/chat-screen"
import { ChangeCard } from "./change-card"
import { DraftChat } from "./draft-chat"
import { m } from "./chat-panel-messages"
import { useArtifactChat } from "./use-artifact-chat"

export interface ChatPanelProps {
  artifact: ArtifactMeta
  selection: SelectionContext | null
  close: () => void
  clearSelection?: () => void
}

const NEW = "new"
// A chip of what the conversation is about: the artifact, or the selection.
const CHIP = "inline-flex h-6 max-w-40 items-center gap-1 overflow-hidden rounded-tag bg-control px-2 text-label text-ellipsis whitespace-nowrap text-fg-muted"
const MORE = 20 // other readable chats offered after the artifact's own

export function ChatPanel({ artifact, selection, close, clearSelection }: ChatPanelProps) {
  const { chatId, chats, used, pick, create, failed, ready } = useArtifactChat(artifact)
  const [drafting, setDrafting] = useState(false)
  const choose = (id: string) => (setDrafting(false), pick(id))
  const versions = useResource(() => engine.artifacts.versions(artifact.id), ["artifacts"]).state

  // What each message carries: the selection, or the artifact as a whole when nothing is selected.
  const context = useMemo<SelectionContext>(() => selection ?? { artifactId: artifact.id, kind: artifact.kind, version: artifact.currentVersion, label: artifact.title.slice(0, 200) }, [selection, artifact])

  // The chat the artifact came from, only while the person can read it (it is in their list).
  const origin = chats.find((c) => c.id === artifact.chatId)
  const away = !!origin && (drafting || chatId !== origin.id)

  // The origin under its own heading; then the artifact's other chats (last used first), then the most recent others.
  const items = useMemo(() => {
    const rank = new Map(used.map((u, i) => [u.chatId, i]))
    const rest = chats.filter((c) => c.id !== origin?.id)
    const mine = rest.filter((c) => rank.has(c.id)).sort((a, b) => rank.get(a.id)! - rank.get(b.id)!)
    const others = rest.filter((c) => !rank.has(c.id)).slice(0, MORE)
    const row = (c: (typeof chats)[number]) => ({ id: c.id, label: chatTitle(c), icon: CommentIcon, checked: !drafting && c.id === chatId })
    const following = [...mine, ...others].map(row)
    return [
      { id: NEW, label: m("newChat"), icon: Plus },
      ...(origin ? [{ type: "section" as const, label: m("origin") }, row(origin)] : []),
      ...(origin && following.length ? [{ type: "section" as const, label: m("otherChats") }] : []),
      ...following
    ]
  }, [chats, used, origin, chatId, drafting])
  const current = chats.find((c) => c.id === chatId)

  const chips = (
    <span className="flex min-w-0 flex-wrap items-center gap-1.5">
      <span className={CHIP} title={artifact.title}>{artifact.title}</span>
      {selection && (
        <span className={CHIP}>
          <span className="truncate">{selection.label || m("selection")}</span>
          {clearSelection && <IconButton icon={Close} label={m("clearSelection")} onPress={clearSelection} />}
        </span>
      )}
    </span>
  )

  // `acp` is the hook of artifact-shell.css (beside the list this panel overlays the editor).

  return (
    <SidePanel className="w-95 min-w-0" aria-label={m("panel", { title: artifact.title })}>
      <header className="flex min-h-(--topbar-h) flex-none items-center justify-between gap-2 px-3">
        <Menu
          trigger={<Button variant="ghost" size="sm">{drafting ? m("newChat") : current ? chatTitle(current) : m("pickNone")}<ChevronDown size={16} aria-hidden /></Button>}
          lead="icon"
          items={items}
          onAction={(id) => (id === NEW ? setDrafting(true) : choose(id))}
        />
        <span className="flex flex-none items-center gap-1">
          {away && <IconButton icon={Undo} label={m("backToOrigin")} onPress={() => choose(origin.id)} />}
          <IconButton icon={Close} label={m("close")} onPress={close} />
        </span>
      </header>
      {versions.kind === "ready" && <ChangeCard artifact={artifact} versions={versions.data} />}
      <div className="flex min-h-0 flex-1 flex-col [&>.chat-screen]:min-h-0 [&>.chat-screen]:flex-1">
        {drafting ? (
          <DraftChat context={context} bar={chips} create={create} onSent={choose} />
        ) : chatId ? (
          <ChatScreen key={chatId} chatId={chatId} embedded bar={chips} artifact={context} />
        ) : ready ? (
          <div className="p-3">
            <EmptyRow title={m("emptyTitle")} hint={failed ? m("newFailed") : m("emptyHint")} action={<Button size="sm" onPress={() => setDrafting(true)}>{m("start")}</Button>} />
          </div>
        ) : null}
      </div>
    </SidePanel>
  )
}
