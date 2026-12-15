// Who answers in a chat (apps/desktop/src/screens/members.rs; the web's TeamPicker): the header's overlapping faces open a
// list of the members (the lead badged, Make lead and × on the others; a name opens that agent's session in this chat),
// then who can join: the agents in reach not here yet (a search past 8) and the teams (one press adds the members not
// here yet, up to 8 in all; what didn't fit is said). The chat-core header renders <MemberPicker>.
import { engine } from "../../../engine"
import { t } from "@zorel/i18n"
import { AgentFace, Button, IconButton, SearchField, cx } from "@zorel/ui"
import { Plus, People, Close } from "@zorel/icons"
import { useState } from "react"
import { Dialog, DialogTrigger, Popover, Button as AriaButton } from "react-aria-components"
import { useOpenNewAgent } from "../../agents/new-agent/new-agent-host"
import { useAction } from "./action"
import type { ChatContext } from "./context"
import { Text } from "./ui"
import { callable, CHAT_MEMBERS_MAX, crewOf, handleOf, matches, teamsIn, withLead, withTeam } from "./rules"

const MEMBER_OPEN = "flex min-w-0 flex-1 items-center gap-2.5 rounded-inset bg-transparent px-2 py-1.5 text-left text-fg [font:inherit] data-[disabled]:opacity-45"
const HEADING = "m-0 px-2 pt-1.5 pb-0.5 text-left text-small leading-small font-medium text-fg-muted"
const NAMES = "flex min-w-0 flex-1 flex-col gap-0.5"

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
    <DialogTrigger>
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
      <Popover className="zr-popover" placement="bottom end">
        <Dialog className="flex max-h-120 w-80 flex-col gap-0.5 overflow-y-auto outline-none [&>h3~h3]:mt-1.5" aria-label={t("team.title")}>
          {({ close }) => (
            <>
              <h3 className={HEADING}>{t("team.title")}</h3>
              {members.map((a, i) => (
                <div key={a.id} className="flex items-center gap-1 rounded-inset pr-1.5 focus-within:bg-hover hover:bg-hover">
                  <AriaButton
                    className={MEMBER_OPEN}
                    aria-label={`${t("team.session")} · ${a.name}`}
                    onPress={() => {
                      close()
                      onSession(a.id)
                    }}
                  >
                    <AgentFace name={a.name} color={a.color} position={position(a.id)} size={24} />
                    <span className={NAMES}>
                      <span className="min-w-0 truncate">{a.name}</span>
                      <Text as="span" className="min-w-0 truncate">{i === 0 ? t("team.leadHint") : `@${handleOf(a.name)} · ${a.model}`}</Text>
                    </span>
                  </AriaButton>
                  {i === 0 ? (
                    <span className="zr-pill zr-pill-accent">{t("team.lead")}</span>
                  ) : (
                    // The lead's model drives the chat, so it follows the new lead.
                    <Button size="sm" variant="ghost" onPress={() => void apply(withLead(chat.agentIds, a.id), { model: a.model })}>
                      {t("team.makeLead")}
                    </Button>
                  )}
                  {/* A chat always keeps one agent: the last one can't be removed, only swapped for another. */}
                  {members.length > 1 && <IconButton icon={Close} label={t("team.removeMember", { name: a.name })} onPress={() => void apply(chat.agentIds.filter((id) => id !== a.id))} />}
                </div>
              ))}
              {shown.length > 0 || candidates.length > 0 ? <h3 className={HEADING}>{t("team.add")}</h3> : null}
              {candidates.length > SEARCH_AT && <SearchField fill label={t("agents.search")} value={query} onChange={setQuery} />}
              {candidates.length > 0 && shown.length === 0 && <Text>{t("agents.noMatch")}</Text>}
              {shown.map((a) => (
                <AriaButton
                  key={a.id}
                  className={cx(MEMBER_OPEN, "w-full data-[hovered]:bg-control")}
                  aria-label={a.name}
                  isDisabled={chat.agentIds.length >= CHAT_MEMBERS_MAX}
                  // The first one in also brings the chat its model.
                  onPress={() => void apply([...chat.agentIds, a.id], first ? { model: a.model, unpin: true } : {})}
                >
                  <AgentFace name={a.name} color={a.color} position={position(a.id)} size={24} />
                  <span className={NAMES}>
                    <span className="min-w-0 truncate">{a.name}</span>
                    {a.title && <Text as="span" className="min-w-0 truncate">{a.title}</Text>}
                  </span>
                  <Plus size={16} aria-hidden />
                </AriaButton>
              ))}
              {/* Spec 042: a new agent made from here joins this channel (or this chat's project). */}
              <AriaButton
                className={cx(MEMBER_OPEN, "w-full data-[hovered]:bg-control")}
                onPress={() => (close(), openNewAgent(chat.projectId ? { kind: "project", id: chat.projectId } : { kind: "chat", id: chatId }))}
              >
                <span className="min-w-0 flex-1">{t("newAgent.create")}</span>
                <Plus size={16} aria-hidden />
              </AriaButton>
              <TeamRows chatId={chatId} ctx={ctx} onAdd={(ids, model, spill) => (setOverflow(spill), apply(ids, model ? { model, unpin: first } : {}))} />
              {overflow > 0 && <Text>{t("teams.overflow", { count: overflow })}</Text>}
              {members.length === 0 && candidates.length === 0 && (
                <Text>
                  {t("team.noAgents")} {t("team.noAgentsHint")}
                </Text>
              )}
              {members.length > 1 && <Text>{t("team.mentionHint")}</Text>}
              {action.error && (
                <Text tone="error" role="alert">
                  {action.error}
                </Text>
              )}
            </>
          )}
        </Dialog>
      </Popover>
    </DialogTrigger>
  )
}

function TeamRows({ ctx, onAdd }: { chatId: string; ctx: ChatContext; onAdd: (ids: string[], model: string | undefined, overflow: number) => void }) {
  const chat = ctx.chat
  if (!chat) return null
  const reach = callable(ctx.agents, crewOf(ctx)).map((a) => a.id)
  const teams = teamsIn(ctx.teams, chat.projectId)
  if (teams.length === 0) return null
  return (
    <>
      <h3 className={HEADING}>{t("teams.addTeam")}</h3>
      {teams.map((team) => {
        const add = withTeam(team.agentIds, reach, chat.agentIds)
        const done = add.added.length === 0
        const nameOf = (id: string) => ctx.agents.find((a) => a.id === id)?.name ?? id
        const model = chat.agentIds.length === 0 ? ctx.agents.find((a) => a.id === add.added[0])?.model : undefined
        return (
          <AriaButton key={team.id} className={cx(MEMBER_OPEN, "w-full data-[hovered]:bg-control")} aria-label={team.name} isDisabled={done} onPress={() => onAdd(add.ids, model, add.overflow)}>
            <People size={20} aria-hidden />
            <span className={NAMES}>
              <span className="min-w-0 truncate">{team.name}</span>
              <Text as="span" className="min-w-0 truncate">{done ? t("teams.allIn") : t("teams.added", { names: add.added.map(nameOf).join(", ") })}</Text>
            </span>
            <Plus size={16} aria-hidden />
          </AriaButton>
        )
      })}
    </>
  )
}
