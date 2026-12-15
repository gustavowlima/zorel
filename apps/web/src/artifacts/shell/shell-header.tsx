// The frame's header: where you are, who is here, whether it is saved (said once), and the artifact's actions.
import type { ArtifactMeta } from "@zorel/client"
import { formatAge, t } from "@zorel/i18n"
import { AvatarStack, Button, IconButton, Menu, type Participant, Tooltip } from "@zorel/ui"
import { More, Maximize, PanelRight, Close } from "@zorel/icons"
import { shownOf } from "../shared/shown-title"
import { ArtifactTitle } from "./artifact-title"
import { TopBar, TopBarEnd, TopBarRow } from "../../shell/top-bar"
import { menuIcon } from "../shared/menu-icons"
import { togglePagesOpen, usePagesOpen } from "../shared/pages-open"
import { dropdownItems, headerMenu } from "./menus"
import { m as cm } from "../comments/messages"
import { m } from "./messages"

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

export function ShellHeader({ findRef, artifact, mode, participants, onExpand, onClose, onList, onShare, onAvatars, onChat, chatOpen, comments, onMenu }: Props) {
  const canShare = artifact.access === "edit"
  const pagesOpen = usePagesOpen()
  // A document's pages sidebar (on the right of the editor) is toggled from the header's right side.
  const pagesToggle = artifact.kind === "document" && (
    <Tooltip text={m("pages")}><IconButton icon={PanelRight} label={m("pages")} aria-pressed={pagesOpen} onPress={togglePagesOpen} /></Tooltip>
  )
  const title = (heading: "h1" | "h2") => <ArtifactTitle id={artifact.id} title={artifact.title} shown={shownOf(artifact)} canRename={artifact.source === "own" && artifact.access === "edit"} onList={onList} heading={heading} compact={mode === "panel"} parentId={artifact.parentId} />
  const status = (
    <>
      {artifact.access !== "edit" && <span className="rounded-tag bg-control px-1.5 text-label whitespace-nowrap text-fg-muted">{m("viewOnly")}</span>}
      {/* Saved is said here and nowhere else: the editors do not repeat it. */}
      <span className="text-label whitespace-nowrap text-fg-dim group-data-[mode=panel]/ash:hidden">{artifact.currentVersion > 0 ? m("savedAt", { time: formatAge(artifact.updatedAt) }) : m("saved")}</span>
    </>
  )
  const actions = (
    <>
      <span ref={findRef} className="flex items-center empty:hidden" />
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
      {pagesToggle}
      {comments && (
        <Button size="sm" variant={comments.open ? "primary" : "secondary"} aria-pressed={comments.open} aria-label={comments.count > 0 ? cm("buttonCount", { n: comments.count }) : cm("button")} onPress={comments.onToggle}>
          {cm("button")}
          {comments.count > 0 && <span className="ml-1.5 min-w-4.5 rounded-control bg-accent-soft px-1.5 text-center text-label leading-label text-accent-text" aria-hidden>{comments.count}</span>}
        </Button>
      )}
      {canShare && <Button size="sm" onPress={onShare}>{m("share")}</Button>}
      {onChat && <Button size="sm" variant={chatOpen ? "primary" : "secondary"} aria-pressed={chatOpen} onPress={onChat}>{m("chat")}</Button>}
      {mode === "panel" && onExpand && <Tooltip text={m("expand")}><IconButton icon={Maximize} label={m("expand")} onPress={onExpand} /></Tooltip>}
      <Menu trigger={<Tooltip text={t("common.more")}><IconButton icon={More} label={t("common.more")} /></Tooltip>} lead="icon" items={dropdownItems(headerMenu(artifact), menuIcon)} onAction={onMenu} />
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
