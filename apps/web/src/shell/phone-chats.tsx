// A phone's Chats page, one of its tabs (phone-tabs.tsx): every chat, whose turn it is first, with its actions in sight.
import { formatAge, t } from "@zorel/i18n"
import { AgentFace, IconButton, Menu, cx } from "@zorel/ui"
import { CommentIcon, More, Plus, Search } from "@zorel/icons"
import { useContext, useState } from "react"
import { Navigate, useNavigate } from "react-router"
import { ChannelNewDialog } from "./channel-new"
import { chatDetail, chatTitle, statusLabel } from "./labels"
import { paths } from "./navigation"
import { faceState, lifted, ordered } from "./order"
import { usePhone } from "./phone-nav"
import { PaletteOpener } from "./phone-tabs"
import { DeleteChatDialog, RenameChatDialog } from "./shell-dialogs"
import { ownChats, useShell } from "./store"
import { TopBar } from "./top-bar"
import type { Agent, Chat, Statuses } from "./types"

const ROW = "flex min-h-17 w-full cursor-default items-center gap-3.5 border-0 bg-transparent px-(--page-pad) py-2 text-left text-body text-fg outline-none [font-family:inherit] active:bg-hover focus-visible:bg-hover"

/** The face of the agent who worked last (the status's, else the lead): the chat's mark. */
function ChatMark({ chat, statuses, agents, size = 20 }: { chat: Chat; statuses: Statuses; agents: readonly Agent[]; size?: number }) {
  const status = statuses.get(chat.id)
  const id = status?.agentId ?? chat.agentIds[0]
  const index = agents.findIndex((a) => a.id === id)
  const state = faceState(status)
  return (
    <span className="group/mark relative inline-flex min-w-5 flex-none items-center justify-center text-fg-muted" data-state={state}>
      {index >= 0 ? <AgentFace name={agents[index]!.name} color={agents[index]!.color} position={index} size={size} working={state === "working"} /> : <CommentIcon size={16} aria-hidden />}
      {state !== "idle" && <i className={cx("absolute -right-0.75 -bottom-0.75 size-2 rounded-full border-2 border-frame bg-success", "group-data-[state=waiting]/mark:bg-warning group-data-[state=failed]/mark:bg-danger")} aria-hidden />}
    </span>
  )
}

export default function PhoneChats() {
  const { chats, desk, agents, models, statuses } = useShell()
  const navigate = useNavigate()
  const phone = usePhone()
  const openPalette = useContext(PaletteOpener)
  const [dialog, setDialog] = useState<{ kind: "rename" | "delete"; chat: Chat } | { kind: "channel" }>()
  const status = lifted(chats, statuses)
  const list = ordered(ownChats(chats, desk), status)
  const closeDialog = () => setDialog(undefined)
  // Where there is room, the chats are the column beside the rail.
  if (!phone) return <Navigate to={paths.home()} replace />

  const chatRow = (c: Chat) => {
    const s = status.get(c.id)
    const state = faceState(s)
    return (
      <div key={c.id} className="flex items-center">
        <button type="button" className={cx(ROW, "min-w-0 flex-1 pr-0")} onClick={() => navigate(paths.chat(c.id))}>
          <ChatMark chat={c} statuses={status} agents={agents} size={32} />
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline gap-3">
              <span className={cx("min-w-0 flex-1 truncate", (state === "waiting" || s?.unread) && "font-semibold")}>{chatTitle(c)}</span>
              <span className="flex-none text-small leading-small text-fg-dim tabular-nums">{formatAge(Math.max(c.lastAt ?? c.createdAt, s?.updatedAt ?? 0))}</span>
            </span>
            <span className={cx("block truncate text-small leading-small", state === "waiting" ? "text-warning" : state === "failed" ? "text-danger" : "text-fg-muted")}>{(s && statusLabel(s, agents)) || chatDetail(c, agents, models)}</span>
          </span>
        </button>
        <Menu
            trigger={<IconButton icon={More} label={t("nav.moreFor", { name: chatTitle(c) })} className="mr-2 text-fg-muted" />}
            items={[{ id: "rename", label: t("common.rename") }, { id: "delete", label: t("common.delete"), danger: true }]}
            onAction={(id) => setDialog({ kind: id as "rename" | "delete", chat: c })}
          />
      </div>
    )
  }

  return (
    <>
      <TopBar title={t("nav.chats")}>
        <IconButton icon={Search} iconSize={20} label={t("nav.searchOrGo")} onPress={openPalette} />
        <IconButton icon={Plus} iconSize={20} label={t("channel.new")} onPress={() => setDialog({ kind: "channel" })} />
      </TopBar>
      {list.length === 0 && <p className="m-0 px-(--page-pad) py-2 text-small text-fg-muted">{t("nav.noChats")}</p>}
      <div className="pb-4">{list.map(chatRow)}</div>
      {dialog?.kind === "rename" && <RenameChatDialog chatId={dialog.chat.id} title={dialog.chat.title} onClose={closeDialog} onDone={closeDialog} />}
      {dialog?.kind === "delete" && <DeleteChatDialog chatId={dialog.chat.id} onClose={closeDialog} onDelete={() => {}} />}
      {dialog?.kind === "channel" && <ChannelNewDialog projectId={null} onClose={closeDialog} onOpened={(id) => navigate(paths.chat(id))} />}
    </>
  )
}
