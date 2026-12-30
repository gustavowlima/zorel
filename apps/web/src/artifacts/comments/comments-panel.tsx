// The comments of an artifact in a right drawer: the filter (open, resolved, mine), the order (position or time), the threads, a
// new comment being written, and the states of loading, failed and empty. It never branches on the artifact's kind: where a
// thread points is the kind's `ANCHOR_UI` entry.
import type { ArtifactShare, Thread } from "@zorel/client"
import { filterThreads, orderThreads, type ThreadOrder } from "@zorel/comment-core"
import { Filter } from "@zorel/icons"
import { Button, CenterSpinner, Drawer, EmptyRow, FloatingPanel, IconButton, Menu, SearchField } from "@zorel/ui"
import { useEffect, useMemo, useState } from "react"
import type { Who } from "../shell/use-who"
import { anchorUi } from "./anchor-ui"
import { Composer } from "./composer"
import { type MentionTarget, mentionTargets } from "./mention-targets"
import { m } from "./messages"
import { ThreadCard } from "./thread-card"
import type { CommentsHost } from "./use-comments"
import { Quote } from "./quote"

type View = "open" | "resolved" | "mine"
/** What each view asks of the store's own filter (mine reads every status). */
/** The title and its bar as tall and as quiet as the tabs of the chat's side panel. */
const HEAD = "[&_.zr-drawer-head]:min-h-10 [&_.zr-drawer-head]:py-0 [&_.zr-drawer-title]:text-small [&_.zr-drawer-title]:font-medium phone:[&_.zr-drawer-head]:py-1.5"
/** A loading, failed or empty panel: some air around its single child. */
const STATE = "px-4 py-6"

const STORE_FILTER = { open: "open", resolved: "resolved", mine: "all" } as const
const EMPTY = { open: ["empty", "emptyHint"], resolved: ["emptyResolved", undefined], mine: ["emptyMine", undefined] } as const

interface Props {
  host: CommentsHost
  find: (kind: "person" | "agent", id: string) => Who
  people: readonly Who[]
  agents: readonly Who[]
  share: ArtifactShare | undefined
  ownerType: "person" | "agent"
  ownerId: string
  /** Opens the share dialog (only for someone who may share). */
  onShare?: (() => void) | undefined
}

export function CommentsPanel({ host, find, people, agents, share, ownerType, ownerId, onShare }: Props) {
  const [view, setView] = useState<View>("open")
  const [order, setOrder] = useState<ThreadOrder>("recent")
  const [query, setQuery] = useState("")
  const { snapshot, store } = host
  const ui = anchorUi(host.artifact.kind)
  const targets = useMemo<MentionTarget[]>(() => mentionTargets({ ownerType, ownerId }, share, people, agents), [ownerType, ownerId, share, people, agents])

  useEffect(() => store.setFilter(STORE_FILTER[view]), [store, view])
  useEffect(() => store.setOrder(order), [store, order])

  // A thread's number: its place by when it was started, among all of them (resolved ones keep theirs).
  const numbers = useMemo(() => new Map([...snapshot.all].sort((a, b) => a.createdAt - b.createdAt).map((t, i) => [t.id, i + 1] as const)), [snapshot.all])
  const mine = useMemo(() => filterThreads(snapshot.all, { mine: host.me }), [snapshot.all, host.me])
  const shown = useMemo(() => {
    const base: readonly Thread[] = view === "mine" ? mine : snapshot.threads
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    const said = (thread: Thread) => thread.comments.map((c) => `${c.body} ${find(c.author.kind, c.author.id).name}`).join(" ").toLowerCase()
    const found = words.length ? base.filter((thread) => words.every((w) => said(thread).includes(w))) : base
    return orderThreads(found, order, (anchor) => anchorUi(anchor.kind)?.rank(host.editor(), anchor))
  }, [view, mine, snapshot.threads, order, host, query, find])

  // The thread the content pointed at comes into view.
  useEffect(() => {
    if (host.active) document.getElementById(`cm-thread-${host.active}`)?.scrollIntoView?.({ block: "nearest" })
  }, [host.active])

  const [emptyTitle, emptyHint] = query.trim() ? ((["noMatch", undefined]) as const) : EMPTY[view]
  const body = () => {
    if (snapshot.state === "loading") return <div className={STATE}><CenterSpinner label={m("loading")} /></div>
    if (snapshot.state === "failed") {
      return (
        <div className={STATE} role="alert">
          <EmptyRow title={m("loadFailed")} action={<Button size="sm" onPress={() => void store.refresh()}>{m("retry")}</Button>} />
        </div>
      )
    }
    if (shown.length === 0 && !host.draft) {
      const hint = emptyHint && !host.canComment ? m("emptyHintReadOnly") : emptyHint ? m(emptyHint === "emptyHint" && host.artifact.kind === "board" ? "emptyHintBoard" : emptyHint) : undefined
      return <div className={STATE}><EmptyRow title={m(emptyTitle)} {...(hint ? { hint } : {})} /></div>
    }
    return (
      <ul className="m-0 flex list-none flex-col gap-1 p-2">
        {shown.map((thread) => (
          <li key={thread.id}><ThreadCard thread={thread} number={numbers.get(thread.id)} host={host} find={find} targets={targets} onShare={onShare} unfolded={query.trim() !== ""} /></li>
        ))}
      </ul>
    )
  }

  return (
    <Drawer title={m("panel")} label={m("panel")} closeLabel={m("close")} resizeLabel={m("resize")} onClose={host.closePanel} width={360} className={HEAD}>
      {/* nothing said yet: nothing to search or filter */}
      {snapshot.all.length > 0 && (
        <div className="flex items-center gap-2 border-b border-border bg-surface px-3 py-2 sticky top-0 z-10">
          <SearchField className="min-w-0 flex-1" fill size="sm" label={m("searchLabel")} value={query} onChange={setQuery} />
          <Menu
            trigger={<IconButton icon={Filter} className="flex-none data-[active]:bg-accent-soft data-[active]:text-accent" label={m("filter")} data-active={view !== "open" || order !== "recent" || undefined} />}
            items={[
              { id: "view:open", label: `${m("filterOpen")} · ${snapshot.counts.open}`, checked: view === "open" },
              { id: "view:resolved", label: `${m("filterResolved")} · ${snapshot.counts.resolved}`, checked: view === "resolved" },
              { id: "view:mine", label: `${m("filterMine")} · ${mine.length}`, checked: view === "mine" },
              ...(ui ? [{ type: "separator" as const }, { id: "order:recent", label: m("orderTime"), checked: order !== "position" }, { id: "order:position", label: m("orderPosition"), checked: order === "position" }] : [])
            ]}
            lead="check"
            onAction={(id) => (id.startsWith("view:") ? setView(id.slice(5) as View) : setOrder(id.slice(6) as ThreadOrder))}
          />
        </div>
      )}
      {body()}
    </Drawer>
  )
}
