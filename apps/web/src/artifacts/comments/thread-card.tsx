// One thread: who said what and when (replies under the first comment), the text it is about, resolve or reopen, "go to" and a
// reply box. Edit and delete belong to the comment's own author only; resolve to an editor, or to the thread's author.
import type { Comment, Thread } from "@zorel/client"
import { formatAge } from "@zorel/i18n"
import { AgentFace, Button, ConfirmDialog, IconButton, Menu, PersonAvatar, Tooltip } from "@zorel/ui"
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
}

const ACTIONS = [
  { id: "edit", label: () => m("edit"), icon: Pencil },
  { id: "delete", label: () => m("delete"), icon: Trash, danger: true }
] as const

function Author({ comment, host, find }: { comment: Comment; host: CommentsHost; find: Props["find"] }) {
  const who = find(comment.author.kind, comment.author.id)
  const mine = comment.author.kind === host.me.kind && comment.author.id === host.me.id
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      {comment.author.kind === "agent" ? <AgentFace name={who.name} color={who.color} size={24} /> : <PersonAvatar name={who.name} color={who.color} size={24} />}
      <span className="truncate text-small font-semibold">{mine ? m("youLabel") : who.name}</span>
    </span>
  )
}

export function ThreadCard({ thread, number, host, find, targets, onShare }: Props) {
  const [editing, setEditing] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<Comment | null>(null)
  const [replying, setReplying] = useState(false)
  const [failed, setFailed] = useState(false)
  /** A change to the thread; when it fails the card says so (it never fails silently). */
  const attempt = (run: Promise<unknown>) => run.then(() => setFailed(false), () => setFailed(true))
  const ui = anchorUi(thread.anchor.kind)
  const orphan = host.isOrphan(thread)
  const quote = ui?.quote(thread.anchor, host.editor())
  const hidden = orphan ? undefined : host.editor()?.hidden?.(thread)
  const pending = host.snapshot.pending.has(thread.id)
  const isMine = (c: Comment) => c.author.kind === host.me.kind && c.author.id === host.me.id
  const mayResolve = host.canResolveAny || (host.canComment && thread.author.kind === host.me.kind && thread.author.id === host.me.id)
  const showLocate = ui && (!quote || orphan)
  const active = host.active === thread.id

  return (
    <article
      id={`cm-thread-${thread.id}`}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: the card is the unit a keyboard user moves between; Enter or focus marks it active.
      tabIndex={0}
      className="group/thread animate-float-in motion-reduce:animate-none flex flex-col gap-0.5 rounded-item px-2 py-2 transition-[background-color] duration-(--dur-fast) ease-out hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent data-[active]:bg-accent-faint motion-reduce:transition-none"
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
      onKeyDown={(e) => { if (e.key === "Enter" && e.target === e.currentTarget) host.setActive(thread.id) }}
      onFocus={(e) => { if (e.target === e.currentTarget) host.setActive(thread.id) }}
    >
      {thread.status === "resolved" && <span className="sr-only">{m("resolvedBy")}</span>}
      {orphan ? (
        <div className="flex flex-col gap-1.5">
          <span className="self-start rounded-tag bg-warning-soft px-2 text-label leading-label text-warning">{m("orphaned")}</span>
          {quote && <Quote tone="warning" className="self-start">{m("orphanedQuote", { quote })}</Quote>}
        </div>
      ) : (
        quote && thread.anchor.kind !== "board" && (
          <Quote as="button" type="button" className="self-start" onClick={() => host.goTo(thread)} aria-label={m("goTo")}>
            {quote}
          </Quote>
        )
      )}
      {hidden && (
        <div className="flex items-center gap-2 text-label leading-label text-fg-muted" role="note">
          <span>{m("hiddenByFilter")}</span>
          {hidden.reveal && <Button variant="ghost" size="sm" onPress={() => { hidden.reveal?.(); setTimeout(() => host.goTo(thread), 80) /* the view redraws first */ }}>{m("clearFilter")}</Button>}
        </div>
      )}
      <ul className="m-0 flex list-none flex-col gap-2 p-0 group-data-[status=resolved]/thread:opacity-70 group-data-[pending]/thread:opacity-60">
        {thread.comments.map((comment) => (
          <li key={comment.id} className="group/comment flex flex-col gap-1 not-first:ml-3 not-first:border-l not-first:border-border not-first:pl-3 data-[pending]:opacity-60" data-pending={host.snapshot.pending.has(comment.id) || undefined}>
            <div className="flex min-h-(--control-h-xs) items-center gap-2">
              {number !== undefined && comment.id === thread.comments[0]?.id && <span className="flex-none text-label text-fg-dim tabular-nums">#{number}</span>}
              <Author comment={comment} host={host} find={find} />
              <time className="flex-none text-label text-fg-dim" dateTime={new Date(comment.createdAt).toISOString()}>{formatAge(comment.createdAt)}</time>
              {host.snapshot.pending.has(comment.id) && <span className="flex-none text-label text-fg-dim">{m("sending")}</span>}
              {comment.editedAt !== undefined && <span className="flex-none text-label text-fg-dim">{m("edited")}</span>}
              {isMine(comment) && host.canComment && editing !== comment.id && (
                <span className="ml-auto [&_button]:size-(--control-h-xs) opacity-0 transition-opacity duration-(--dur-fast) ease-out group-focus-within/comment:opacity-100 group-hover/comment:opacity-100 motion-reduce:transition-none [@media(hover:none)]:opacity-100">
                  <Menu
                    trigger={<IconButton icon={More} label={t("common.more")} size="sm" />}
                    lead="icon"
                    items={ACTIONS.map((a) => ({ id: a.id, label: a.label(), icon: a.icon, ...("danger" in a && { danger: true }) }))}
                    onAction={(id) => (id === "edit" ? setEditing(comment.id) : setDeleting(comment))}
                  />
                </span>
              )}
            </div>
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
          </li>
        ))}
      </ul>
      {!replying && (host.canComment || mayResolve || showLocate) && (
        <div className="-ml-1.5 flex flex-wrap items-center gap-1 [&_button]:px-1.5 [&_button]:text-fg-muted">
          {host.canComment && <Button variant="ghost" size="xs" onPress={() => setReplying(true)}>{m("reply")}</Button>}
          {mayResolve && (
            <Button variant="ghost" size="xs" onPress={() => void attempt(thread.status === "open" ? host.store.resolve(thread.id) : host.store.reopen(thread.id))}>
              {thread.status === "open" ? <Check size={14} aria-hidden /> : <RotateLeft size={14} aria-hidden />}
              {thread.status === "open" ? m("resolve") : m("reopen")}
            </Button>
          )}
          {showLocate && (orphan
            ? <span title={m("goToGone")}><IconButton icon={Locate} size="xs" label={m("goToGone")} isDisabled /></span> // disabled: the target is gone, the title says why
            : <Tooltip text={m("goTo")}><IconButton icon={Locate} size="xs" label={m("goTo")} onPress={() => host.goTo(thread)} /></Tooltip>)}
        </div>
      )}
      {failed && <p className="m-0 text-label leading-label text-danger" role="alert">{m("failedAction")}</p>}
      {replying && (
        <Composer
          placeholder={m("replyPlaceholder")}
          submitLabel={m("reply")}
          label={m("reply")}
          targets={targets}
          find={find}
          autoFocus
          onShare={onShare}
          onCancel={() => setReplying(false)}
          onSubmit={(body) => host.store.reply(thread.id, body, host.me).then(() => setReplying(false))}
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
