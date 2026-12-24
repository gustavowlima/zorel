// Who answers in a chat (apps/desktop/src/screens/members.rs; the web's TeamPicker): the header's overlapping faces open a
// list of the members (the lead badged, Make lead and × on the others; a name opens that agent's session in this chat),
// then who can join: the agents in reach not here yet (a search past 8) and the teams (one press adds the members not
// here yet, up to 8 in all; what didn't fit is said). The chat-core header renders <MemberPicker>.
import { engine } from "../../../engine"
import { t } from "@zorel/i18n"
import { AgentFace, Button, IconButton, MenuList, MenuRow, MenuSearch, MenuSection, MenuSeparator, Pill, Popover } from "@zorel/ui"
import { Plus, People, Close } from "@zorel/icons"
import { useState, type ReactNode } from "react"
import { Button as AriaButton } from "react-aria-components"
import { useOpenNewAgent } from "../../agents/new-agent/new-agent-host"
import { useAction } from "./action"
import type { ChatContext } from "./context"
import { Text } from "./ui"
import { callable, CHAT_MEMBERS_MAX, crewOf, handleOf, matches, teamsIn, withLead, withTeam } from "./rules"

/** A member's name, laid out as a MenuRow: its row also holds buttons, so it can't be one. */
const MEMBER_OPEN = "flex min-h-(--menu-row-h) min-w-0 flex-1 cursor-default items-center gap-2 rounded-inset border-0 bg-transparent px-2 py-1 text-left text-small leading-small text-fg outline-none [font-family:inherit]"

/** Past this many candidates the list gets a search field. */
const SEARCH_AT = 8

interface MemberPickerProps {
  chatId: string
  ctx: ChatContext
  /** A member's name was pressed: show that agent's session. */
  onSession: (agentId: string) => void
  /** Called after the chat's agents changed (the chat list is read again). */
  onChanged?: () => void
}

export function MemberPicker({ chatId, ctx, onSession, onChanged }: MemberPickerProps) {
  const chat = ctx.chat
  const action = useAction()
  const openNewAgent = useOpenNewAgent()
  const [query, setQuery] = useState("")
  const [overflow, setOverflow] = useState(0)
  const [open, setOpen] = useState(false)
  if (!chat) return null
  const position = (id: string) => Math.max(0, ctx.agents.findIndex((a) => a.id === id))
  const members = chat.agentIds.flatMap((id) => ctx.agents.find((a) => a.id === id) ?? [])
  const names = members.map((a) => a.name).join(", ")
  const reach = callable(ctx.agents, crewOf(ctx))
  const candidates = reach.filter((a) => !chat.agentIds.includes(a.id))
  const typed = candidates.length > SEARCH_AT ? query : ""
  const shown = candidates.filter((a) => matches(typed, a.name, [handleOf(a.name), a.title]))
  const first = chat.agentIds.length === 0
  const apply = async (ids: readonly string[], options: { model?: string; unpin?: boolean } = {}) => {
    await action.run("team", () => engine.panels.setTeam(chatId, ids, options), { fallback: t("git.failed") })
    onChanged?.()
  }
  return (
    <Popover
      label={t("team.title")}
      placement="bottom end"
      body="menu"
      className="w-80"
      isOpen={open}
      onOpenChange={setOpen}
      trigger={
        <AriaButton className="inline-flex h-(--control-h-sm) items-center gap-1.5 rounded-control bg-transparent px-1.5 text-fg-muted [font:inherit] data-[hovered]:bg-control-hover" aria-label={members.length === 0 ? t("team.add") : t("chat.members", { names })}>
          {members.length === 0 ? (
            <>
              <Plus size={16} aria-hidden /> {t("team.add")}
            </>
          ) : (
            members.map((a, i) => (
              <span key={a.id} className="inline-flex rounded-full border-2 border-canvas" style={{ marginLeft: i > 0 ? -6 : 0 }}>
                <AgentFace name={a.name} color={a.color} position={position(a.id)} size={22} />
              </span>
            ))
          )}
        </AriaButton>
      }
    >
      <MenuList label={t("team.title")} role="group" className="max-h-[min(26rem,70vh)]">
        {members.length > 0 && <MenuSection>{t("team.title")}</MenuSection>}
        {members.map((a, i) => (
          <li key={a.id} className="flex items-center gap-1 rounded-inset pr-1.5 focus-within:bg-hover hover:bg-hover">
            <AriaButton
              className={MEMBER_OPEN}
              aria-label={`${t("team.session")} · ${a.name}`}
              onPress={() => {
                setOpen(false)
                onSession(a.id)
              }}
            >
              <AgentFace name={a.name} color={a.color} position={position(a.id)} size={20} />
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                {a.name}
                <span className="block text-label leading-label text-fg-muted">{i === 0 ? t("team.leadHint") : `@${handleOf(a.name)} · ${a.model}`}</span>
              </span>
            </AriaButton>
            {i === 0 ? (
              <Pill tone="accent">{t("team.lead")}</Pill>
            ) : (
              // The lead's model drives the chat, so it follows the new lead.
              <Button size="xs" variant="ghost" onPress={() => void apply(withLead(chat.agentIds, a.id), { model: a.model })}>
                {t("team.makeLead")}
              </Button>
            )}
            {/* A chat always keeps one agent: the last one can't be removed, only swapped for another. */}
            {members.length > 1 && <IconButton icon={Close} label={t("team.removeMember", { name: a.name })} onPress={() => void apply(chat.agentIds.filter((id) => id !== a.id))} />}
          </li>
        ))}
        {members.length > 1 && <PanelNote>{t("team.mentionHint")}</PanelNote>}
        {candidates.length > 0 && <MenuSection>{t("team.add")}</MenuSection>}
        {candidates.length > SEARCH_AT && <MenuSearch label={t("agents.search")} value={query} onChange={setQuery} />}
        {candidates.length > 0 && shown.length === 0 && <PanelNote>{t("agents.noMatch")}</PanelNote>}
        {shown.map((a) => (
          <MenuRow
            key={a.id}
            mark={<AgentFace name={a.name} color={a.color} position={position(a.id)} size={20} />}
            label={a.name}
            {...(a.title ? { description: a.title } : {})}
            trailing={<Plus size={16} aria-hidden />}
            disabled={chat.agentIds.length >= CHAT_MEMBERS_MAX}
            // The first one in also brings the chat its model.
            onPress={() => void apply([...chat.agentIds, a.id], first ? { model: a.model, unpin: true } : {})}
          />
        ))}
        <TeamRows ctx={ctx} onAdd={(ids, model, spill) => (setOverflow(spill), apply(ids, model ? { model, unpin: first } : {}))} />
        {overflow > 0 && <PanelNote>{t("teams.overflow", { count: overflow })}</PanelNote>}
        {members.length === 0 && candidates.length === 0 && (
          <PanelNote>
            {t("team.noAgents")} {t("team.noAgentsHint")}
          </PanelNote>
        )}
        <MenuSeparator />
        {/* Spec 042: a new agent made from here joins this channel (or this chat's project). */}
        <MenuRow icon={Plus} label={t("newAgent.create")} onPress={() => (setOpen(false), openNewAgent(chat.projectId ? { kind: "project", id: chat.projectId } : { kind: "chat", id: chatId }))} />
        {action.error && (
          <li className="px-2 py-1">
            <Text tone="error" role="alert">{action.error}</Text>
          </li>
        )}
      </MenuList>
    </Popover>
  )
}

function TeamRows({ ctx, onAdd }: { ctx: ChatContext; onAdd: (ids: string[], model: string | undefined, overflow: number) => void }) {
  const chat = ctx.chat
  if (!chat) return null
  const reach = callable(ctx.agents, crewOf(ctx)).map((a) => a.id)
  const teams = teamsIn(ctx.teams, chat.projectId)
  if (teams.length === 0) return null
  return (
    <>
      <MenuSection>{t("teams.addTeam")}</MenuSection>
      {teams.map((team) => {
        const add = withTeam(team.agentIds, reach, chat.agentIds)
        const done = add.added.length === 0
        const nameOf = (id: string) => ctx.agents.find((a) => a.id === id)?.name ?? id
        const model = chat.agentIds.length === 0 ? ctx.agents.find((a) => a.id === add.added[0])?.model : undefined
        return (
          <MenuRow
            key={team.id}
            mark={<People size={20} aria-hidden />}
            label={team.name}
            description={done ? t("teams.allIn") : t("teams.added", { names: add.added.map(nameOf).join(", ") })}
            trailing={<Plus size={16} aria-hidden />}
            disabled={done}
            onPress={() => onAdd(add.ids, model, add.overflow)}
          />
        )
      })}
    </>
  )
}

/** A line of help among the rows, on their text margin. */
const PanelNote = ({ children }: { children: ReactNode }) => <li className="px-2 py-1 text-label leading-label text-fg-muted">{children}</li>
