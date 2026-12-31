// The comments of the open artifact, for the shell and for the editor inside it (spec 044, comments.md section 4). The shell
// mounts `CommentsProvider` around its header, body and panel; the header button, the panel and the editor all read the same
// host. The store is created once for the app (it keeps one entry per artifact on screen, one shared push subscription).
//
// An editor never talks to the panel: it registers a `CommentHandle` (what it can select and locate), tells which anchors it
// cannot find (`orphans`), and opens a thread when its marker is clicked (`openThread`).
import { type Anchor, type Author, type CommentSnapshot, createCommentStore, type Thread } from "@zorel/client"
import { ConfirmDialog } from "@zorel/ui"
import { createContext, createElement, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import { engine } from "../../engine"
import { useMe } from "../shell/use-room"
import { anchorUi, type CommentHandle } from "./anchor-ui"
import { m } from "./messages"

let shared: ReturnType<typeof createCommentStore> | undefined
const appStore = () => (shared ??= createCommentStore(engine.comments, (onChanged) => engine.threadChanges(onChanged)))

export type CommentStoreHandle = ReturnType<ReturnType<typeof createCommentStore>["open"]>

export interface CommentsHost {
  readonly artifact: { readonly id: string; readonly kind: string; readonly access: string }
  readonly store: CommentStoreHandle
  readonly snapshot: CommentSnapshot
  readonly me: Author
  /** Add threads and replies (the `comment` and `edit` levels). */
  readonly canComment: boolean
  /** Resolve or reopen any thread (the `edit` level); anyone else only their own. */
  readonly canResolveAny: boolean
  /** This kind of artifact has anchors the person can create from the content (an `ANCHOR_UI` entry). */
  readonly canAnchor: boolean
  readonly panelOpen: boolean
  openPanel(): void
  closePanel(): void
  togglePanel(): void
  /** The thread highlighted in the content and in the panel. */
  readonly active: string | null
  setActive(id: string | null): void
  /** Drag a pin: the thread moves to this anchor (a board only). Shown at once, taken back if the engine refuses. */
  movePin(id: string, anchor: Anchor): void
  /** May this person move the thread: its author (who may comment) or an editor. */
  canMove(id: string): boolean
  /** May resolve or reopen it: an editor, or whoever started it. */
  canResolve(thread: Thread): boolean
  /** May delete the whole conversation: only whoever started it. */
  canDelete(thread: Thread): boolean
  /** Asks, then deletes the whole conversation (nothing for someone who may not). */
  askDelete(id: string): void
  /** An editor's marker was clicked: open the panel on that thread. */
  openThread(id: string): void
  /** A new comment being written on this anchor (taken from the selection when it started). */
  readonly draft: Anchor | null
  /** Where the draft's box floats: the selection, or the last press (a board click), in viewport pixels. */
  readonly draftAt: { x: number; y: number } | null
  /** Start a comment on the editor's current selection (or on `anchor`); with nothing to comment on it only opens the panel. */
  startDraft(anchor?: Anchor): void
  cancelDraft(): void
  register(handle: CommentHandle | null): void
  readonly editor: () => CommentHandle | null
  /** The editor says which threads' targets it cannot find now; the host tells the engine once per change (edit level). */
  orphans(gone: ReadonlySet<string>): void
  isOrphan(thread: Thread): boolean
  /** Take the content to the thread's anchor and highlight it. */
  goTo(thread: Thread): boolean
  /** An old version is on screen: its content is not the live one, so nothing can be anchored to it. */
  setFrozen(on: boolean): void
  /** True while an old version is on screen: an editor then neither registers nor reports orphans. */
  readonly frozen: boolean
  /** The content moved under the anchors (a row was inserted): redraw what says where a thread is. */
  refresh(): void
}

const Context = createContext<CommentsHost | null>(null)
/** The comments host of the open artifact, or null outside a shell (an editor mounted alone, a test). */
export const useCommentsHost = () => useContext(Context)
/** Inside it there is no host: an artifact shown inside another (an inline table in a document) keeps its comments off, they belong to the shell's artifact. */
export const NoComments = ({ children }: { children: ReactNode }) => createElement(Context.Provider, { value: null }, children)

interface Props {
  artifact: { readonly id: string; readonly kind: string; readonly access: string }
  children: ReactNode
  /** Tests give their own store. */
  store?: ReturnType<typeof createCommentStore>
}

export function CommentsProvider({ artifact, children, store: given }: Props) {
  const me = useMe()
  const author = useMemo<Author>(() => ({ kind: "person", id: me.id }), [me.id])
  const handle = useMemo(() => (given ?? appStore()).open(artifact.id), [given, artifact.id])
  const snapshot = useSyncExternalStore(handle.subscribe, handle.getSnapshot, handle.getSnapshot)
  const [panelOpen, setPanelOpen] = useState(false)
  const [active, setActive] = useState<string | null>(null)
  const [draft, setDraft] = useState<Anchor | null>(null)
  const [draftAt, setDraftAt] = useState<{ x: number; y: number } | null>(null)
  const lastPress = useRef<{ x: number; y: number } | null>(null)
  useEffect(() => {
    // Where the person last pressed or right-clicked on the content: a press inside a menu (the "Comment" row) does not count, so the
    // box opens where the menu was asked for.
    const note = (e: PointerEvent | MouseEvent) => {
      if (e.target instanceof Element && e.target.closest("[role=menu],[role=menuitem],[role=dialog]")) return
      lastPress.current = { x: e.clientX, y: e.clientY }
    }
    window.addEventListener("pointerdown", note, true)
    window.addEventListener("contextmenu", note, true)
    return () => {
      window.removeEventListener("pointerdown", note, true)
      window.removeEventListener("contextmenu", note, true)
    }
  }, [])
  const [frozen, setFrozen] = useState(false)
  const [moved, setMoved] = useState(0)
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set())
  const editor = useRef<CommentHandle | null>(null)
  const told = useRef(new Map<string, boolean>())
  const frozenNow = useRef(false)
  frozenNow.current = frozen
  const threads = useRef(snapshot.all)
  threads.current = snapshot.all
  const { id, kind, access } = artifact
  const canComment = (access === "comment" || access === "edit") && !frozen
  const [deleting, setDeleting] = useState<Thread | null>(null)
  const isMine = useCallback((thread: Pick<Thread, "author">) => thread.author.kind === author.kind && thread.author.id === author.id, [author])
  const ui = anchorUi(kind)

  const startDraft = useCallback(
    (anchor?: Anchor) => {
      if (!canComment) return
      const next = anchor ?? ui?.current(editor.current) ?? null
      if (next) {
        const sel = window.getSelection()
        const box = sel && !sel.isCollapsed && sel.rangeCount ? sel.getRangeAt(0).getBoundingClientRect() : null
        setDraftAt(anchor || !box?.width ? lastPress.current : { x: box.left, y: box.bottom })
        setDraft(next)
      }
    },
    [canComment, ui]
  )

  // Mod+Alt+M: comment on the selection, in every kind. `code`, not `key`: Alt+M types another character on a Mac.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.code !== "KeyM" || !event.altKey || !(event.metaKey || event.ctrlKey) || event.shiftKey) return
      event.preventDefault()
      startDraft()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [startDraft])

  // A new artifact starts clean.
  useEffect(() => {
    setActive(null)
    setDraft(null)
    setGone(new Set())
    told.current.clear()
  }, [id])

  const orphans = useCallback(
    (now: ReadonlySet<string>) => {
      if (frozenNow.current) return // an old version's content is not what the threads point at: it reports nothing
      setGone((before) => (before.size === now.size && [...now].every((x) => before.has(x)) ? before : new Set(now)))
      if (access !== "edit") return // only an editor may tell the engine
      for (const thread of threads.current) {
        const isGone = now.has(thread.id)
        // Once per change: a thread already flagged by the engine, or already told, is not told again.
        if (isGone === thread.orphaned || told.current.get(thread.id) === isGone) continue
        told.current.set(thread.id, isGone)
        engine.comments.setOrphaned(id, thread.id, isGone).catch(() => told.current.delete(thread.id))
      }
    },
    [id, access]
  )

  const host = useMemo<CommentsHost>(
    () => ({
      artifact: { id, kind, access },
      store: handle,
      snapshot,
      me: author,
      canComment,
      canResolveAny: access === "edit",
      canAnchor: ui !== undefined,
      panelOpen,
      openPanel: () => setPanelOpen(true),
      closePanel: () => (setPanelOpen(false), setDraft(null)),
      togglePanel: () => setPanelOpen((on) => (on ? (setDraft(null), false) : true)),
      active,
      setActive,
      openThread: (thread) => (setActive(thread), setPanelOpen(true)),
      movePin: (thread, anchor) => void handle.move(thread, anchor).catch(() => {}), // the store already took the pin back
      canMove: (thread) => {
        const t = snapshot.all.find((x) => x.id === thread)
        return canComment && !!t && (access === "edit" || isMine(t))
      },
      canResolve: (thread) => access === "edit" || (canComment && isMine(thread)),
      canDelete: (thread) => canComment && isMine(thread),
      askDelete: (thread) => {
        const t = snapshot.all.find((x) => x.id === thread)
        if (t && canComment && isMine(t)) setDeleting(t)
      },
      draft,
      draftAt,
      startDraft,
      cancelDraft: () => setDraft(null),
      // Nothing to anchor on while an old version shows.
      register: (next) => {
        editor.current = frozenNow.current ? null : next
      },
      editor: () => editor.current,
      orphans,
      isOrphan: (thread) => thread.orphaned || gone.has(thread.id),
      setFrozen,
      frozen,
      refresh: () => setMoved((n) => n + 1),
      goTo: (thread) => {
        setActive(thread.id)
        return ui?.locate(editor.current, thread) ?? false
      }
    }),
    [id, kind, access, handle, snapshot, author, isMine, canComment, ui, panelOpen, active, draft, draftAt, startDraft, orphans, gone, frozen, moved]
  )
  const ask = createElement(ConfirmDialog, {
    title: m("deleteThreadTitle"),
    body: deleting && deleting.count > 1 ? m("deleteThreadBody", { n: deleting.count - 1 }) : m("deleteThreadAlone"),
    action: m("delete"),
    cancel: m("cancel"),
    isOpen: deleting !== null,
    onCancel: () => setDeleting(null),
    onConfirm: () => {
      if (!deleting) return
      setDeleting(null)
      handle.removeThread(deleting.id).then(() => setActive(null), () => (setActive(deleting.id), setPanelOpen(true))) // it stays, open where it can be tried again
    }
  })
  return createElement(Context.Provider, { value: host }, children, ask)
}
