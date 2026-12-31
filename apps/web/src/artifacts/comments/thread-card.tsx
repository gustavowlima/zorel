// One thread as a conversation: faces in a left gutter joined by a line, everything said in one column beside them, the thread's
// own actions (go to, resolve or reopen) on the first author's line and, when open, a reply field at its end. A long thread folds its older replies. Edit and delete belong to the comment's own author only; resolve to an editor, or to the thread's author.
import type { Comment, Thread } from "@zorel/client"
import { formatAge } from "@zorel/i18n"
import { AgentFace, Button, ConfirmDialog, cx, IconButton, Menu, PersonAvatar, Pill, Tooltip } from "@zorel/ui"
import { t } from "@zorel/i18n"
import { Check, Locate, More, Pencil, RotateLeft, Trash } from "@zorel/icons"
import { useState } from "react"
import type { Who } from "../shell/use-who"
import { anchorUi } from "./anchor-ui"
import { Composer } from "./composer"
import { MentionBody } from "./mention-body"
import type { MentionTarget } from "./mention-targets"
import { m } from "./messages"
import { Quote } from "./quote"
import type { CommentsHost } from "./use-comments"

interface Props {
  thread: Thread
  /** The thread's number in this artifact (by when it was started): `#2`. */
  number?: number | undefined
  host: CommentsHost
  find: (kind: "person" | "agent", id: string) => Who
  targets: readonly MentionTarget[]
  onShare?: (() => void) | undefined
  /** Shows every reply (a search may have matched one that would be folded). */
  unfolded?: boolean
}

/** A thread with more replies than this folds the older ones and keeps the last `KEPT`. */
const FOLD_OVER = 3
const KEPT = 2

/** Always shown in the open thread and on a touch screen; in the others while the pointer or the focus is on them. */
const ON_HOVER = "opacity-0 transition-opacity duration-(--dur-fast) ease-out group-focus-within/thread:opacity-100 group-hover/thread:opacity-100 group-data-[active]/thread:opacity-100 motion-reduce:transition-none [@media(hover:none)]:opacity-100"

/** The line from one face down to the next, 4px short of each (a face is 24px, centred on the author's line; the rows are 12px apart). */
const JOINED = "not-last:before:absolute not-last:before:top-[calc(var(--control-h-xs)/2+16px)] not-last:before:bottom-[calc(4px-var(--control-h-xs)/2)] not-last:before:left-3 not-last:before:w-px not-last:before:bg-border-strong"

const ACTIONS = [
  { id: "edit", label: () => m("edit"), icon: Pencil },
  { id: "delete", label: () => m("delete"), icon: Trash, danger: true }
] as const
/** The first comment carries the thread: deleting it takes the whole conversation. */
const ROOT_ACTIONS = [ACTIONS[0], { ...ACTIONS[1], label: () => m("deleteThread") }] as const

/** The text a thread is about: a way to it, or what it said when it is gone. */
function About({ quote, orphan, onGo }: { quote: string | null | undefined; orphan: boolean; onGo: () => void }) {
  if (!orphan) return quote ? <Quote as="button" type="button" className="self-start" onClick={onGo} aria-label={m("goTo")}>{quote}</Quote> : null
  return (
    <div className="flex flex-col gap-1.5">
      <span className="self-start rounded-tag bg-warning-soft px-2 text-label leading-label text-warning">{m("orphaned")}</span>
      {quote && <Quote tone="warning" className="self-start">{m("orphanedQuote", { quote })}</Quote>}
    </div>
  )
}

export function ThreadCard({ thread, number, host, find, targets, onShare, unfolded = false }: Props) {
  const [editing, setEditing] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<Comment | null>(null)
  /** Words left in the reply field keep it there after another thread is opened. */
  const [drafting, setDrafting] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const [failed, setFailed] = useState(false)
  /** A change to the thread; when it fails the card says so (it never fails silently). */
  const attempt = (run: Promise<unknown>) => run.then(() => setFailed(false), () => setFailed(true))
  const ui = anchorUi(thread.anchor.kind)
  const orphan = host.isOrphan(thread)
  const quote = ui?.quote(thread.anchor, host.editor())
  // On a board the card itself goes to the place, so the quote is not repeated unless the place is gone.
  const about = orphan || thread.anchor.kind !== "board" ? quote : undefined
  const hidden = orphan ? undefined : host.editor()?.hidden?.(thread)
  const pending = host.snapshot.pending.has(thread.id)
  const isMine = (c: Comment) => c.author.kind === host.me.kind && c.author.id === host.me.id
  const mayResolve = host.canResolve(thread)
  const showLocate = ui && (!about || orphan)
  const [first, ...replies] = thread.comments
  const folded = !unfolded && !showAll && replies.length > FOLD_OVER ? replies.length - KEPT : 0
  const active = host.active === thread.id

  const threadActions = (
    <>
      {showLocate && (orphan
        ? <span title={m("goToGone")}><IconButton icon={Locate} size="xs" label={m("goToGone")} isDisabled /></span> // disabled: the target is gone, the title says why
        : <Tooltip text={m("goTo")}><IconButton icon={Locate} size="xs" label={m("goTo")} onPress={() => host.goTo(thread)} /></Tooltip>)}
      {mayResolve && (thread.status === "open"
        ? <Tooltip text={m("resolve")}><IconButton icon={Check} size="xs" label={m("resolve")} onPress={() => void attempt(host.store.resolve(thread.id))} /></Tooltip>
        : <Tooltip text={m("reopen")}><IconButton icon={RotateLeft} size="xs" label={m("reopen")} onPress={() => void attempt(host.store.reopen(thread.id))} /></Tooltip>)}
    </>
  )

  const row = (comment: Comment, root: boolean) => {
    const who = find(comment.author.kind, comment.author.id)
    const sending = host.snapshot.pending.has(comment.id)
    return (
      <li key={comment.id} className={cx("relative flex gap-2 data-[pending]:opacity-60", JOINED)} data-pending={sending || undefined}>
        <span className="flex h-(--control-h-xs) w-6 flex-none items-center justify-center">
          {comment.author.kind === "agent" ? <AgentFace name={who.name} color={who.color} size={24} /> : <PersonAvatar name={who.name} color={who.color} size={24} />}
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex min-h-(--control-h-xs) items-center gap-2">
            <span className="flex min-w-0 items-baseline gap-2">
              <span className="truncate text-body leading-body font-medium">{isMine(comment) ? m("youLabel") : who.name}</span>
              <time className="flex-none text-small text-fg-muted" dateTime={new Date(comment.createdAt).toISOString()}>{formatAge(comment.createdAt)}</time>
              {root && number !== undefined && <span className="flex-none text-small text-fg-muted tabular-nums">#{number}</span>}
              {sending && <span className="flex-none text-small text-fg-muted">{m("sending")}</span>}
              {comment.editedAt !== undefined && <span className="flex-none text-small text-fg-muted">{m("edited")}</span>}
            </span>
            <span className={cx("-mr-1 ml-auto flex flex-none items-center [&_button]:text-fg-muted [&_button:hover]:text-fg", ON_HOVER)}>
              {isMine(comment) && host.canComment && editing !== comment.id && (
                <Menu
                  trigger={<IconButton icon={More} label={t("common.more")} size="xs" />}
                  lead="icon"
                  items={(root ? ROOT_ACTIONS : ACTIONS).map((a) => ({ id: a.id, label: a.label(), icon: a.icon, ...("danger" in a && { danger: true }) }))}
                  onAction={(id) => (id === "edit" ? setEditing(comment.id) : root ? host.askDelete(thread.id) : setDeleting(comment))}
                />
              )}
              {root && threadActions}
            </span>
          </div>
          {root && <About quote={about} orphan={orphan} onGo={() => host.goTo(thread)} />}
          {editing === comment.id ? (
            <Composer
              initial={comment.body}
              submitLabel={m("save")}
              label={m("edit")}
              targets={targets}
              find={find}
              autoFocus
              onShare={onShare}
              onCancel={() => setEditing(null)}
              onSubmit={(body) => host.store.edit(thread.id, comment.id, body).then(() => setEditing(null))}
            />
          ) : (
            <MentionBody body={comment.body} find={find} />
          )}
        </div>
      </li>
    )
  }

  return (
    <article
      id={`cm-thread-${thread.id}`}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: the card is the unit a keyboard user moves between; Enter or focus marks it active.
      tabIndex={0}
      className="group/thread animate-float-in motion-reduce:animate-none flex flex-col gap-2 rounded-block border border-transparent p-3 transition-[background-color] duration-(--dur-fast) ease-out hover:bg-hover focus-visible:bg-hover data-[active]:border-border data-[active]:bg-raised motion-reduce:transition-none"
      data-status={thread.status}
      data-active={active || undefined}
      data-orphan={orphan || undefined}
      data-pending={pending || undefined}
      aria-label={quote ? `${ui?.label() ?? ""} ${quote}` : ui?.label()}
      onClick={(e) => {
        host.setActive(thread.id)
        // A press on the card itself (not on a control inside it) takes the content to where the comment is.
        if (!orphan && ui && !(e.target as HTMLElement).closest("button,a,input,textarea,[role=menu]")) host.goTo(thread)
      }}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return
        if (e.key === "Enter") host.setActive(thread.id)
        if (e.key === "Delete" || e.key === "Backspace") host.askDelete(thread.id)
      }}
      onFocus={(e) => { if (e.target === e.currentTarget) host.setActive(thread.id) }}
    >
      {thread.status === "resolved" && <Pill tone="success" className="inline-flex items-center gap-1 self-start"><Check size={12} aria-hidden />{m("resolvedBy")}</Pill>}
      {hidden && (
        <div className="flex items-center gap-2 pl-8 text-label leading-label text-fg-muted" role="note">
          <span>{m("hiddenByFilter")}</span>
          {hidden.reveal && <Button variant="ghost" size="sm" onPress={() => { hidden.reveal?.(); setTimeout(() => host.goTo(thread), 80) /* the view redraws first */ }}>{m("clearFilter")}</Button>}
        </div>
      )}
      <ul className="m-0 flex list-none flex-col gap-3 p-0 group-data-[status=resolved]/thread:text-fg-muted group-data-[pending]/thread:opacity-60">
        {first && row(first, true)}
        {folded > 0 && (
          <li className={cx("relative pl-8", JOINED, "before:top-0!")}>
            <Button variant="ghost" size="xs" className="-ml-1.5 px-1.5 text-fg-muted" onPress={() => setShowAll(true)}>{m("earlierReplies", { n: folded })}</Button>
          </li>
        )}
        {replies.slice(folded).map((comment) => row(comment, false))}
      </ul>
      {failed && <p className="m-0 pl-8 text-label leading-label text-danger" role="alert">{m("failedAction")}</p>}
      {host.canComment && (active || drafting) && (
        <Composer
          inline
          placeholder={m("replyPlaceholder")}
          submitLabel={m("reply")}
          label={m("reply")}
          targets={targets}
          find={find}
          onShare={onShare}
          onDraft={setDrafting}
          onSubmit={(body) => host.store.reply(thread.id, body, host.me)}
        />
      )}
      <ConfirmDialog
        title={m("deleteTitle")}
        body={m("deleteBody")}
        action={m("delete")}
        cancel={m("cancel")}
        isOpen={deleting !== null}
        onCancel={() => setDeleting(null)}
        onConfirm={() => {
          const target = deleting
          setDeleting(null)
          if (target) void attempt(host.store.remove(thread.id, target.id))
        }}
      />
    </article>
  )
}
