// The frame's header: where you are, who is here, whether it is saved (said once), and the artifact's actions.
import type { ArtifactMeta } from "@zorel/client"
import { formatAge, t } from "@zorel/i18n"
import { AvatarStack, Button, IconButton, Menu, type Participant, Tooltip } from "@zorel/ui"
import { More, Close, Search } from "@zorel/icons"
import { shownOf } from "../shared/shown-title"
import { ArtifactTitle } from "./artifact-title"
import { TopBar, TopBarEnd, TopBarRow } from "../../shell/top-bar"
import { menuIcon } from "../shared/menu-icons"
import { usePagesOpen } from "../shared/pages-open"
import { dropdownItems, headerMenu } from "./menus"
import { m as cm } from "../comments/messages"
import { m } from "./messages"
import { requestFind } from "../shared/find/find-bus"
import "../shared/find/find.css"
import { m as findLabel } from "../shared/find/messages"
import { useShortcutLabel } from "../../shell/shortcuts"

interface Props {
  /** Receives the element the editor's find bar is drawn in (before the actions). */
  findRef?: (el: HTMLElement | null) => void
  artifact: ArtifactMeta
  mode: "page" | "panel"
  participants: readonly Participant[]
  /** Back to the list: the route, or closing the panel. */
  onList: () => void
  onExpand?: (() => void) | undefined
  onClose?: (() => void) | undefined
  /** Undo and redo of the open editor, when it has them. */
  onShare: () => void
  onAvatars: (x: number, y: number) => void
  /** Present only when a chat panel exists (W9); the button is absent otherwise. */
  onChat?: (() => void) | undefined
  chatOpen: boolean
  /** Present for the kinds that have comments: the panel's button, with the number of open threads. */
  comments?: { open: boolean; count: number; onToggle: () => void } | undefined
  onMenu: (id: string) => void
}

/** A hairline between the header's groups: search, people and panels, more. */
const Divider = () => <span className="h-4 w-px flex-none bg-border-strong" aria-hidden />

/** The kinds whose editor has a find bar. */
const SEARCHABLE: ReadonlySet<string> = new Set(["document", "sheet", "board"])

export function ShellHeader({ findRef, artifact, mode, participants, onExpand, onClose, onList, onShare, onAvatars, onChat, chatOpen, comments, onMenu }: Props) {
  const canShare = artifact.access === "edit"
  const keycap = useShortcutLabel()
  const pagesOpen = usePagesOpen()
  // Pages, Chat and Expand live in the "…" (their state is the check); the header keeps people, Comments, Share and Close.
  const checked: Readonly<Record<string, boolean>> = { pages: pagesOpen, chat: chatOpen }
  const moreItems = dropdownItems(headerMenu(artifact, { chat: onChat !== undefined, expand: mode === "panel" && onExpand !== undefined }), menuIcon).map((item) => (checked[item.id] ? { ...item, checked: true } : item))
  const others = participants.length - 1
  const title = (heading: "h1" | "h2") => <ArtifactTitle id={artifact.id} title={artifact.title} shown={shownOf(artifact)} canRename={artifact.source === "own" && artifact.access === "edit"} onList={onList} heading={heading} compact={mode === "panel"} parentId={artifact.parentId} />
  const status = (
    <>
      {artifact.access !== "edit" && <span className="rounded-tag bg-control px-1.5 text-label whitespace-nowrap text-fg-muted">{m("viewOnly")}</span>}
      {/* Saved is said here and nowhere else: the editors do not repeat it. */}
      <span className="text-label whitespace-nowrap text-fg-dim max-[640px]:hidden group-data-[mode=panel]/ash:hidden">{artifact.currentVersion > 0 ? m("savedAt", { time: formatAge(artifact.updatedAt) }) : m("saved")}</span>
    </>
  )
  const actions = (
    <>
      <span ref={findRef} className="find-header-slot flex items-center">
        {SEARCHABLE.has(artifact.kind) && (
          <button
            type="button"
            data-find-field
            className="flex h-(--control-h-sm) w-44 cursor-default items-center gap-2 rounded-control border border-border bg-field px-3 text-left text-small text-fg-muted outline-none hover:border-border-strong focus-visible:border-accent-line max-[860px]:w-8 max-[860px]:justify-center max-[860px]:px-0"
            onClick={requestFind}
          >
            <Search size={16} aria-hidden className="flex-none" />
            <span className="min-w-0 flex-1 truncate max-[860px]:hidden">{findLabel("placeholder")}</span>
            <kbd className="flex-none text-label text-fg-dim [font-family:inherit] max-[860px]:hidden" aria-hidden>{keycap("artifactFind")}</kbd>
          </button>
        )}
      </span>
      {SEARCHABLE.has(artifact.kind) && <Divider />}
      {participants.length > 0 && (
        <button
          type="button"
          className="inline-flex cursor-default rounded-control bg-transparent p-0.5 hover:bg-hover"
          onClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect()
            onAvatars(box.left, box.bottom + 4)
          }}
        >
          <AvatarStack people={participants} label={m("participants")} size={24} />
        </button>
      )}
      {comments && (
        <Button size="sm" variant="ghost" className="aria-pressed:bg-accent-soft aria-pressed:text-accent-text" aria-pressed={comments.open} aria-label={comments.count > 0 ? cm("buttonCount", { n: comments.count }) : cm("button")} onPress={comments.onToggle}>
          {cm("button")}
          {comments.count > 0 && <span className="ml-1.5 min-w-4.5 rounded-control bg-accent-soft px-1.5 text-center text-label leading-label text-accent-text" aria-hidden>{comments.count}</span>}
        </Button>
      )}
      {canShare && <Button size="sm" variant="ghost" className="max-[760px]:hidden" onPress={onShare}>{others > 0 ? m("sharedWith", { n: others }) : m("share")}</Button>}
      <Divider />
      <Menu trigger={<Tooltip text={t("common.more")}><IconButton icon={More} label={t("common.more")} /></Tooltip>} lead="icon" items={moreItems} onAction={onMenu} />
      {mode === "panel" && onClose && <Tooltip text={m("closePanel")}><IconButton icon={Close} label={m("closePanel")} onPress={onClose} /></Tooltip>}
    </>
  )
  // Its own route: the app's top bar (Back is the frame's) carries the title and the actions. Beside the list the bar
  // belongs to the list, so the panel draws the same bar (the same TopBarRow and heights) inside itself.
  if (mode === "page") {
    return (
      <TopBar title={shownOf(artifact)} crumbs={title("h1")}>
        {status}
        {actions}
      </TopBar>
    )
  }
  return (
    <header className="flex h-(--topbar-h) flex-none items-center border-b border-border px-(--page-pad)">
      <TopBarRow>
        {title("h2")}
        {status}
        <TopBarEnd>{actions}</TopBarEnd>
      </TopBarRow>
    </header>
  )
}
