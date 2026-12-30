// The Zorel menu on a phone (as the phone app's menu page): a whole page, opened by the mark at the top right. The latest chats
// come first, then the places, then settings. It takes the sidebar's place, which is for a pointer and a wide window.
import { formatAge, t } from "@zorel/i18n"
import { AgentFace, Button, IconButton, Menu, cx } from "@zorel/ui"
import { Bell, Chart, Close, CommentIcon, FolderOpen, Gear, More, Pause, Play, Plus, Search, type ZIcon } from "@zorel/icons"
import { Fragment, type ReactNode, useState } from "react"
import { Dialog, Heading, Modal, ModalOverlay } from "react-aria-components"
import { useLocation, useNavigate } from "react-router"
import { defineMessages } from "../state/messages"
import { ChannelNewDialog } from "./channel-new"
import { chatDetail, chatTitle, statusLabel } from "./labels"
import { chatOf, paths, PLACES, placeOf } from "./navigation"
import { faceState, lifted, mergePlaces, ordered } from "./order"
import { usePrefs } from "./prefs"
import { DeleteChatDialog, RenameChatDialog } from "./shell-dialogs"
import type { PauseState } from "./sidebar-foot"
import { useShell } from "./store"
import type { Agent, Chat, Statuses } from "./types"

const m = defineMessages({
  en: { all: "See all", fewer: "Show less" },
  "pt-BR": { all: "Ver todas", fewer: "Mostrar menos" }
})

/** Chats shown before "See all". */
const LATEST = 3
const ROW = "flex min-h-13 w-full cursor-default items-center gap-4 border-0 bg-transparent px-5 py-1.5 text-left text-body text-fg outline-none [font-family:inherit] focus-visible:bg-hover"

/** The face of the agent who worked last (the status's, else the lead): the chat's mark. */
function ChatMark({ chat, statuses, agents, size = 20 }: { chat: Chat; statuses: Statuses; agents: readonly Agent[]; size?: number }) {
  const status = statuses.get(chat.id)
  const id = status?.agentId ?? chat.agentIds[0]
  const index = agents.findIndex((a) => a.id === id)
  const state = faceState(status)
  return (
    <span className="group/mark relative inline-flex min-w-5 flex-none items-center justify-center text-fg-muted" data-state={state}>
      {index >= 0 ? <AgentFace name={agents[index]!.name} color={agents[index]!.color} position={index} size={size} working={state === "working"} /> : <CommentIcon size={16} aria-hidden />}
      {state !== "idle" && <i className={cx("absolute -right-0.75 -bottom-0.75 size-2 rounded-full border-2 border-frame bg-accent", "group-data-[state=waiting]/mark:bg-warning group-data-[state=failed]/mark:bg-danger")} aria-hidden />}
    </span>
  )
}

function PlaceRow({ icon: Icon, label, here, count, onPress }: { icon: ZIcon; label: string; here?: boolean; count?: number; onPress: () => void }) {
  return (
    <button type="button" className={ROW} aria-current={here ? "page" : undefined} onClick={onPress}>
      <Icon size={22} aria-hidden className={cx("flex-none", here ? "text-accent-text" : "text-fg-secondary")} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {!!count && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-warning px-1.5 text-label leading-none font-bold text-eye tabular-nums">{count}</span>}
    </button>
  )
}

export function PhoneMenu({ isOpen, onClose, onSearch, pause }: { isOpen: boolean; onClose: () => void; onSearch: () => void; pause: PauseState }) {
  return (
    <ModalOverlay isOpen={isOpen} onOpenChange={(open) => !open && onClose()} className="fixed inset-x-0 top-0 z-50 h-(--app-h,100%)">
      <Modal className="h-full bg-canvas pad-safe data-[entering]:animate-nav-in data-[exiting]:animate-nav-out">
        <Dialog className="flex h-full flex-col outline-none">
          <MenuPage onClose={onClose} onSearch={onSearch} pause={pause} />
        </Dialog>
      </Modal>
    </ModalOverlay>
  )
}

function MenuPage({ onClose, onSearch, pause }: { onClose: () => void; onSearch: () => void; pause: PauseState }) {
  const { chats, agents, models, statuses, pending } = useShell()
  const prefs = usePrefs()
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  const [all, setAll] = useState(false)
  const [dialog, setDialog] = useState<{ kind: "rename" | "delete"; chat: Chat } | { kind: "channel" }>()
  const here = placeOf(pathname, search)
  const status = lifted(chats, statuses)
  const lists = ordered(chats.filter((c) => !c.parentId), status)
  const closeDialog = () => setDialog(undefined)

  const chatRow = (c: Chat) => {
    const s = status.get(c.id)
    const state = faceState(s)
    return (
      <div key={c.id} className="flex items-center">
        <button type="button" className={cx(ROW, "min-w-0 flex-1", all && "pr-0")} aria-current={chatOf(pathname) === c.id ? "page" : undefined} onClick={() => navigate(paths.chat(c.id))}>
          <ChatMark chat={c} statuses={status} agents={agents} size={32} />
          <span className="min-w-0 flex-1">
            <span className={cx("block truncate", (state === "waiting" || s?.unread) && "font-semibold")}>{chatTitle(c)}</span>
            <span className={cx("block truncate text-small leading-small", state === "waiting" ? "text-warning" : state === "failed" ? "text-danger" : "text-fg-muted")}>{(s && statusLabel(s, agents)) || chatDetail(c, agents, models)}</span>
          </span>
          <span className="flex-none self-start pt-1 text-small leading-small text-fg-dim tabular-nums">{formatAge(Math.max(c.lastAt ?? c.createdAt, s?.updatedAt ?? 0))}</span>
        </button>
        {all && (
          <Menu
            trigger={<IconButton icon={More} label={t("nav.moreFor", { name: chatTitle(c) })} className="mr-2 text-fg-muted" />}
            items={[{ id: "rename", label: t("common.rename") }, { id: "delete", label: t("common.delete"), danger: true }]}
            onAction={(id) => setDialog({ kind: id as "rename" | "delete", chat: c })}
          />
        )}
      </div>
    )
  }

  const places: ReactNode[] = mergePlaces(prefs.places, PLACES.map((p) => p.id)).flatMap((id) => PLACES.filter((p) => p.id === id && !p.lists)).map((p) => (
    <Fragment key={p.id}>
      <PlaceRow icon={p.icon} label={t(p.label)} here={here === p.id} onPress={() => navigate(p.path === "" ? paths.home() : `/${p.path}`)} />
      {p.path === "" && <PlaceRow icon={Bell} label={t("nav.needsYou")} here={pathname === paths.inbox} count={pending} onPress={() => navigate(paths.inbox)} />}
    </Fragment>
  ))

  return (
    <>
      <header className="flex flex-none items-center gap-2 py-2 pr-3 pl-5">
        <Heading slot="title" className="m-0 min-w-0 flex-1 text-headline leading-10 font-semibold tracking-[-0.01em]">{t("app.name")}</Heading>
        <IconButton icon={Search} iconSize={20} label={t("nav.searchOrGo")} className="size-10 rounded-full bg-control" onPress={onSearch} />
        <IconButton icon={Close} iconSize={20} label={t("common.close")} className="size-10 rounded-full bg-control" onPress={onClose} />
      </header>
      <nav aria-label={t("nav.label")} className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-3">
        <div className="flex items-center justify-between pr-2 pl-5 text-small text-fg-muted">
          <h2 className="m-0 text-small font-normal">{t("nav.chats")}</h2>
          <IconButton icon={Plus} label={t("channel.new")} className="text-fg-muted" onPress={() => setDialog({ kind: "channel" })} />
        </div>
        {lists.length === 0 && <p className="m-0 px-5 py-2 text-small text-fg-muted">{t("nav.noChats")}</p>}
        {(all ? lists : lists.slice(0, LATEST)).map(chatRow)}
        {lists.length > LATEST && <Button variant="ghost" className="ml-14 text-fg-muted" onPress={() => setAll(!all)}>{m(all ? "fewer" : "all")}</Button>}
        <hr className="mx-5 my-2 border-0 border-t border-border" />
        {places}
        <PlaceRow icon={FolderOpen} label={t("nav.projects")} here={pathname.startsWith("/projects")} onPress={() => navigate("/projects")} />
      </nav>
      <footer className="flex flex-none items-center border-t border-border pr-3">
        <PlaceRow icon={Gear} label={t("nav.settings")} here={pathname.startsWith(paths.settings)} onPress={() => navigate(paths.settings)} />
        <IconButton icon={Chart} iconSize={20} label={t("nav.usage")} className="text-fg-secondary" onPress={() => navigate(paths.usage)} />
        <IconButton icon={pause.paused ? Play : Pause} iconSize={20} label={t(pause.paused ? "pause.resume" : "pause.all")} className={pause.paused ? "text-warning" : "text-fg-secondary"} onPress={pause.toggle} />
      </footer>
      {dialog?.kind === "rename" && <RenameChatDialog chatId={dialog.chat.id} title={dialog.chat.title} onClose={closeDialog} onDone={closeDialog} />}
      {dialog?.kind === "delete" && <DeleteChatDialog chatId={dialog.chat.id} onClose={closeDialog} onDelete={() => chatOf(pathname) === dialog.chat.id && navigate(paths.home())} />}
      {dialog?.kind === "channel" && <ChannelNewDialog projectId={null} onClose={closeDialog} onOpened={(id) => navigate(paths.chat(id))} />}
    </>
  )
}
