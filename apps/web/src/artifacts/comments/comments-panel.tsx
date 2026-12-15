// The comments of an artifact in a right drawer: the filter (open, resolved, mine), the order (position or time), the threads, a
// new comment being written, and the states of loading, failed and empty. It never branches on the artifact's kind: where a
// thread points is the kind's `ANCHOR_UI` entry.
import type { ArtifactShare, Thread } from "@zorel/client"
import { filterThreads, orderThreads, type ThreadOrder } from "@zorel/comment-core"
import { SortAsc } from "@zorel/icons"
import { Button, CenterSpinner, Drawer, EmptyState, FloatingPanel, IconButton, Menu, Segmented } from "@zorel/ui"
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
  const { snapshot, store } = host
  const ui = anchorUi(host.artifact.kind)
  const targets = useMemo<MentionTarget[]>(() => mentionTargets({ ownerType, ownerId }, share, people, agents), [ownerType, ownerId, share, people, agents])

  useEffect(() => store.setFilter(STORE_FILTER[view]), [store, view])
  useEffect(() => store.setOrder(order), [store, order])

  const mine = useMemo(() => filterThreads(snapshot.all, { mine: host.me }), [snapshot.all, host.me])
  const shown = useMemo(() => {
    const base: readonly Thread[] = view === "mine" ? mine : snapshot.threads
    return orderThreads(base, order, (anchor) => anchorUi(anchor.kind)?.rank(host.editor(), anchor))
  }, [view, mine, snapshot.threads, order, host])

  // The thread the content pointed at comes into view.
  useEffect(() => {
    if (host.active) document.getElementById(`cm-thread-${host.active}`)?.scrollIntoView?.({ block: "nearest" })
  }, [host.active])

  const [emptyTitle, emptyHint] = EMPTY[view]
  const body = () => {
    if (snapshot.state === "loading") return <div className={STATE}><CenterSpinner label={m("loading")} /></div>
    if (snapshot.state === "failed") {
      return (
        <div className={STATE} role="alert">
          <EmptyState scene="offline" compact title={m("loadFailed")} action={<Button size="sm" onPress={() => void store.refresh()}>{m("retry")}</Button>} />
        </div>
      )
    }
    if (shown.length === 0 && !host.draft) {
      const hint = emptyHint && !host.canComment ? m("emptyHintReadOnly") : emptyHint ? m(emptyHint) : undefined
      return <div className={STATE}><EmptyState scene="inbox" compact title={m(emptyTitle)} {...(hint ? { hint } : {})} /></div>
    }
    return (
      <ul className="m-0 flex list-none flex-col gap-2 p-3">
        {shown.map((thread) => (
          <li key={thread.id}><ThreadCard thread={thread} host={host} find={find} targets={targets} onShare={onShare} /></li>
        ))}
      </ul>
    )
  }

  const draftQuote = host.draft ? anchorUi(host.draft.kind)?.quote(host.draft, host.editor()) : undefined
  return (
    <Drawer title={m("panel")} label={m("panel")} closeLabel={m("close")} resizeLabel={m("resize")} onClose={host.closePanel} width={360}>
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
        <Segmented
          label={m("filter")}
          value={view}
          onChange={(id) => setView(id as View)}
          options={[
            { id: "open", label: m("filterOpen"), count: snapshot.counts.open },
            { id: "resolved", label: m("filterResolved"), count: snapshot.counts.resolved },
            { id: "mine", label: m("filterMine"), count: mine.length }
          ]}
        />
        {ui && (
          <span className="ml-auto">
            <Menu
              trigger={<IconButton icon={SortAsc} label={`${m("order")}: ${order === "position" ? m("orderPosition") : m("orderTime")}`} />}
              items={[{ id: "recent", label: m("orderTime"), checked: order !== "position" }, { id: "position", label: m("orderPosition"), checked: order === "position" }]}
              lead="check"
              onAction={(id) => setOrder(id as ThreadOrder)}
            />
          </span>
        )}
      </div>
      {host.draft && host.canComment && (
        <FloatingPanel
          anchor={host.draftAt ?? { x: window.innerWidth / 2, y: window.innerHeight / 3 }}
          placement="bottom-start"
          gap={-14}
          bare
          className="flex w-96 max-w-[90vw] items-start gap-2"
          role="dialog"
          aria-label={draftQuote ? m("composeNew", { quote: draftQuote }) : m("composeNewNoQuote")}
        >
          {/* The pin: the comment's marker, where the box was opened. */}
          <span className="mt-1 size-8 flex-none rounded-t-full rounded-br-full bg-accent shadow-float" aria-hidden />
          <div className="min-w-0 flex-1">
            <Composer
              pill
              label={m("composeNewNoQuote")}
              placeholder={m("pillPlaceholder")}
              submitLabel={m("send")}
              targets={targets}
              find={find}
              autoFocus
              onShare={onShare}
              onCancel={host.cancelDraft}
              onSubmit={(text) => host.store.add(host.draft!, text, host.me).then(() => host.cancelDraft())}
            />
          </div>
        </FloatingPanel>
      )}
      {body()}
    </Drawer>
  )
}
