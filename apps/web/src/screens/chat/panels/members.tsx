// Who answers in a chat (apps/desktop/src/screens/members.rs; the web's TeamPicker): the header's overlapping faces open a
// list of the members (the lead badged, Make lead and × on the others; a name opens that agent's session in this chat),
// the teams (one press adds the members not here yet, up to 8 in all; what didn't fit is said), then Invite agent (any
// teammate, in a dialog) and Create agent. The chat-core header renders <MemberPicker>.
import { engine } from "../../../engine"
import { t } from "@zorel/i18n"
import { AgentFace, Button, IconButton, MenuList, MenuRow, MenuSection, MenuSeparator, Pill, Popover } from "@zorel/ui"
import { Clock, Plus, People, Close } from "@zorel/icons"
import { useState, type ReactNode } from "react"
import { Button as AriaButton } from "react-aria-components"
import { defineMessages } from "../../../state/messages"
import { InviteAgentsDialog } from "../../agents/invite-agents"
import { useOpenNewAgent } from "../../agents/new-agent/new-agent-host"
import { useAction } from "./action"
import { LeadCheckDialog, LeadCheckRow, useLeadCheck } from "./lead-check"
import type { ChatContext } from "./context"
import { Text } from "./ui"
import { liveAddedIds, PROJECT_AGENTS_MAX } from "../../projects/rules"
import { CHAT_MEMBERS_MAX, handleOf } from "../../../shell/crew"
import { callable, crewOf, teamsIn, withLead, withTeam } from "./rules"

/** A member's name, laid out as a MenuRow: its row also holds buttons, so it can't be one. */
const MEMBER_OPEN = "flex min-h-(--menu-row-h) min-w-0 flex-1 cursor-default items-center gap-2.5 rounded-inset border-0 bg-transparent px-2 py-1 text-left text-small leading-small text-fg outline-none [font-family:inherit]"

/** The marks of the rows under the members, in a column as wide as a face: every name starts at one edge. */
const mark = (icon: ReactNode) => <span className="inline-flex w-6 justify-center text-fg-muted">{icon}</span>
const ACTION_MARK = { team: mark(<People size={16} aria-hidden />), create: mark(<Plus size={16} aria-hidden />), check: mark(<Clock size={16} aria-hidden />) }

const m = defineMessages({
  en: {
    whoAnswers: "Without an @, the lead answers.",
    joinsProject: "This also adds to the project {project}: {names}.",
    projectFull: "The project {project} holds at most {max} agents. Remove one there first."
  },
  "pt-BR": {
    whoAnswers: "Sem @, quem responde é o líder.",
    joinsProject: "Isso também adiciona ao projeto {project}: {names}.",
    projectFull: "O projeto {project} tem no máximo {max} agentes. Remova um dele antes."
  }
})

interface MemberPickerProps {
  chatId: string
  ctx: ChatContext
  /** A member's name was pressed: show that agent's session. */
  onSession: (agentId: string) => void
  /** Called after the chat's agents changed (the chat list is read again). */
  onChanged?: () => void
  /** Controlled by the phone header's "…" menu. */
  isOpen?: boolean
  onOpenChange?: (open: boolean) => void
}

export function MemberPicker({ chatId, ctx, onSession, onChanged, isOpen, onOpenChange }: MemberPickerProps) {
  const chat = ctx.chat
  const action = useAction()
  const openNewAgent = useOpenNewAgent()
  const [overflow, setOverflow] = useState(0)
  const [own, setOwn] = useState(false)
  const open = isOpen ?? own
  const setOpen = (next: boolean) => (setOwn(next), onOpenChange?.(next))
  const [inviting, setInviting] = useState(false)
  const [checking, setChecking] = useState(false)
  const check = useLeadCheck(chatId)
  if (!chat) return null
  const position = (id: string) => Math.max(0, ctx.agents.findIndex((a) => a.id === id))
  const members = chat.agentIds.flatMap((id) => ctx.agents.find((a) => a.id === id) ?? [])
  const names = members.map((a) => a.name).join(", ")
  const candidates = callable(ctx.agents, null).filter((a) => !chat.agentIds.includes(a.id))
  const room = CHAT_MEMBERS_MAX - chat.agentIds.length
  const project = ctx.project
  // A project's chat takes only the project's agents (spec 041), so inviting another brings it into the project first.
  const crew = crewOf(ctx)
  const outside = (ids: readonly string[]) => (crew ? ids.filter((id) => !crew.includes(id)) : [])
  const first = chat.agentIds.length === 0
  const apply = async (ids: readonly string[], options: { model?: string; unpin?: boolean } = {}) => {
    const lead = ctx.agents.find((a) => a.id === ids[0])
    await action.run("team", async () => {
      await engine.panels.setTeam(chatId, ids, options)
      if (lead) await check.follow(lead)
    }, { fallback: t("git.failed") })
    onChanged?.()
  }
  const invite = async (ids: string[]) => {
    const joining = outside(ids)
    if (project && joining.length > 0) {
      const next = [...liveAddedIds(project.agentIds, ctx.agents), ...joining]
      if (next.length > PROJECT_AGENTS_MAX) return m("projectFull", { project: project.name, max: PROJECT_AGENTS_MAX })
      await engine.projects.update(project.id, { agentIds: next })
    }
    // The first one in also brings the chat its model.
    const model = first ? ctx.agents.find((a) => a.id === ids[0])?.model : undefined
    await engine.panels.setTeam(chatId, [...chat.agentIds, ...ids], model ? { model, unpin: true } : {})
    onChanged?.()
    return undefined
  }
  return (
    <>
      <Popover
        label={t("team.title")}
        placement="bottom end"
        body="menu"
        className="w-92"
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
                <AgentFace name={a.name} color={a.color} position={position(a.id)} size={24} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate">{a.name}</span>
                  <span className="truncate text-label leading-label text-fg-muted">{a.title || `@${handleOf(a.name)}`}</span>
                </span>
              </AriaButton>
              {i === 0 ? (
                <Pill tone="accent">{t("team.lead")}</Pill>
              ) : (
                // The lead's model drives the chat, so it follows the new lead.
                <Button size="xs" variant="ghost" className="text-fg-muted" onPress={() => void apply(withLead(chat.agentIds, a.id), { model: a.model })}>
                  {t("team.makeLead")}
                </Button>
              )}
              {/* A chat always keeps one agent: the last one can't be removed, only swapped for another. */}
              {members.length > 1 && <IconButton icon={Close} className="text-fg-muted" label={t("team.removeMember", { name: a.name })} onPress={() => void apply(chat.agentIds.filter((id) => id !== a.id))} />}
            </li>
          ))}
          {members.length > 1 && <PanelNote>{m("whoAnswers")}</PanelNote>}
          <TeamRows ctx={ctx} onAdd={(ids, model, spill) => (setOverflow(spill), apply(ids, model ? { model, unpin: first } : {}))} />
          {overflow > 0 && <PanelNote>{t("teams.overflow", { count: overflow })}</PanelNote>}
          {members.length === 0 && candidates.length === 0 && (
            <PanelNote>
              {t("team.noAgents")} {t("team.noAgentsHint")}
            </PanelNote>
          )}
          <MenuSeparator />
          {members.length > 1 && <LeadCheckRow mark={ACTION_MARK.check} check={check} onPress={() => (setOpen(false), setChecking(true))} />}
          {candidates.length > 0 && <MenuRow className="gap-2.5" mark={ACTION_MARK.team} label={t("team.add")} disabled={room <= 0} onPress={() => (setOpen(false), setInviting(true))} />}
          {/* Spec 042: a new agent made from here joins this channel (or this chat's project). */}
          <MenuRow className="gap-2.5" mark={ACTION_MARK.create} label={t("newAgent.create")} onPress={() => (setOpen(false), openNewAgent(chat.projectId ? { kind: "project", id: chat.projectId } : { kind: "chat", id: chatId }))} />
          {action.error && (
            <li className="px-2 py-1">
              <Text tone="error" role="alert">{action.error}</Text>
            </li>
          )}
        </MenuList>
      </Popover>
      {checking && members[0] && <LeadCheckDialog lead={members[0]} check={check} onClose={() => setChecking(false)} />}
      {inviting && (
        <InviteAgentsDialog
          agents={ctx.agents}
          candidates={candidates}
          room={room}
          note={(ids) => {
            const joining = outside(ids)
            return project && joining.length > 0 ? m("joinsProject", { project: project.name, names: joining.map((id) => ctx.agents.find((a) => a.id === id)?.name ?? id).join(", ") }) : undefined
          }}
          onInvite={invite}
          onClose={() => setInviting(false)}
        />
      )}
    </>
  )
}

function TeamRows({ ctx, onAdd }: { ctx: ChatContext; onAdd: (ids: string[], model: string | undefined, overflow: number) => void }) {
  const chat = ctx.chat
  if (!chat) return null
  const reach = callable(ctx.agents, crewOf(ctx)).map((a) => a.id)
  // A team already here whole has nothing to add, so it isn't offered.
  const teams = teamsIn(ctx.teams, chat.projectId).flatMap((team) => {
    const add = withTeam(team.agentIds, reach, chat.agentIds)
    return add.added.length > 0 ? [{ team, add }] : []
  })
  if (teams.length === 0) return null
  return (
    <>
      <MenuSeparator />
      <MenuSection>{t("teams.addTeam")}</MenuSection>
      {teams.map(({ team, add }) => {
        const nameOf = (id: string) => ctx.agents.find((a) => a.id === id)?.name ?? id
        const model = chat.agentIds.length === 0 ? ctx.agents.find((a) => a.id === add.added[0])?.model : undefined
        return (
          <MenuRow
            key={team.id}
            className="gap-2.5"
            mark={ACTION_MARK.team}
            label={team.name}
            description={t("teams.added", { names: add.added.map(nameOf).join(", ") })}
            trailing={<Plus size={16} aria-hidden />}
            onPress={() => onAdd(add.ids, model, add.overflow)}
          />
        )
      })}
    </>
  )
}

/** A line of help among the rows, on their text margin. */
const PanelNote = ({ children }: { children: ReactNode }) => <li className="px-2 py-1 text-label leading-label text-fg-muted">{children}</li>
