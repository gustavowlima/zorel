// What makes a chat a channel in the side panel (spec 030; apps/desktop/src/screens/chat/side/channel.rs): Members (a team
// server: the people with their roles, the agents; an owner ticks people in or out and changes roles, PUT the whole list)
// and Worktrees (the channel's own folder and each agent's copy: how far it is from its base, its diff stat and whether
// it would clash; owners join or discard an agent's copy, others read it).
import { engine } from "../../../engine"
import { t } from "@zorel/i18n"
import { AgentFace, Button, IconButton, Menu, Section, SearchField, cx } from "@zorel/ui"
import { Folder, Branch, More, Plus } from "@zorel/icons"
import { useState } from "react"
import { useResource } from "../../../state/resource"
import { useAction } from "./action"
import { type ChatContext, initials } from "./context"
import { Choice } from "./overlays"
import { baseOf, isAgents, matches, owns, withMember, withRole, worktreeState, type Person } from "./rules"
import { Actions, Delta, Empty, Initials, MONO, PanelBody, PRESS_ROW, Rows, STATIC_ROW, Text } from "./ui"
import { Failed, Loading } from "../../../components/loaded"

const WORKTREE = "flex items-start gap-3 rounded-card border border-border bg-surface p-3"
// The state word is never alone: its dot takes the same colour.
const STATE_TONE: Record<string, string> = { stateReady: "text-success", stateWorking: "text-accent-text", stateConflict: "text-danger", stateIdle: "text-fg-muted" }

const agentPosition = (ctx: ChatContext, id: string) => Math.max(0, ctx.agents.findIndex((a) => a.id === id))

// ---------- Members ----------
export function MembersTab({ chatId, ctx, onChanged }: { chatId: string; ctx: ChatContext; onChanged: () => void }) {
  const action = useAction()
  const [query, setQuery] = useState("")
  const chat = ctx.chat
  if (!chat) return null
  const owner = owns(chat, ctx.me)
  const nameOf = (id: string) => ctx.people.find((p) => p.id === id)?.name ?? id
  // A private channel lists nobody: just the person.
  const members: Person[] = chat.people.length > 0 ? [...chat.people] : ctx.me ? [{ personId: ctx.me, role: "owner" }] : []
  const agents = chat.agentIds.flatMap((id) => ctx.agents.find((a) => a.id === id) ?? [])
  const set = async (next: Person[]) => {
    await action.run("people", () => engine.panels.setPeople(chatId, next), { fallback: t("channel.panel.failed") })
    onChanged()
  }
  const candidates = ctx.people.filter((p) => !members.some((m) => m.personId === p.id) && p.id !== ctx.me && matches(query, p.name)).slice(0, 6)
  const projectName = (id: string | null) => ctx.projects.find((p) => p.id === id)?.name
  return (
    <PanelBody>
      <div className="flex items-baseline gap-2">
        <h2 className="m-0 text-lead font-semibold">{t("channel.panel.title")}</h2>
        <Text as="span">
          {t("channel.panel.people", { count: members.length })} · {t("channel.panel.agents", { count: agents.length })}
        </Text>
      </div>
      {owner && (
        <Section title={t("channel.panel.addPerson")}>
          <SearchField fill label={t("channel.searchPeople")} value={query} onChange={setQuery} />
          <Text>{t("channel.panel.addHint")}</Text>
          {candidates.length > 0 && (
            <Rows>
              {candidates.map((p) => (
                <li key={p.id}>
                  <button type="button" className={PRESS_ROW} onClick={() => void set(withMember(members, p.id, true))}>
                    <Initials>{initials(p.name)}</Initials>
                    <span className="min-w-0 flex-1 truncate">{p.name}</span>
                    <Plus size={16} aria-hidden />
                  </button>
                </li>
              ))}
            </Rows>
          )}
        </Section>
      )}
      <Section title={t("channel.panel.peopleHeading")}>
        <Rows>
          {members.map((m) => {
            const mine = m.personId === ctx.me
            const name = mine ? t("channel.panel.you") : nameOf(m.personId)
            return (
              <li key={m.personId} className={STATIC_ROW}>
                <Initials>{initials(nameOf(m.personId))}</Initials>
                <span className="min-w-0 flex-1 truncate">{name}</span>
                <Text as="span">{m.role === "owner" ? t("channel.panel.owner") : t("channel.panel.member")}</Text>
                <span className="flex w-8 justify-end">
                  {owner && !mine && (
                    <Menu
                      trigger={<IconButton icon={More} label={t("channel.panel.more", { name })} />}
                      items={[
                        { id: "role", label: m.role === "owner" ? t("channel.panel.makeMember") : t("channel.panel.makeOwner") },
                        { id: "remove", label: t("channel.panel.remove"), danger: true }
                      ]}
                      onAction={(id) =>
                        void set(
                          id === "role"
                            ? withRole(members, m.personId, m.role === "owner" ? "member" : "owner")
                            : // The role goes first: an owner is only taken out as a member.
                              withMember(withRole(members, m.personId, "member"), m.personId, false)
                        )
                      }
                    />
                  )}
                </span>
              </li>
            )
          })}
        </Rows>
      </Section>
      <Section title={t("channel.panel.agentsHeading")}>
        <Rows>
          {agents.map((a) => (
            <li key={a.id} className={STATIC_ROW}>
              <AgentFace name={a.name} color={a.color} position={agentPosition(ctx, a.id)} size={24} />
              <span className="min-w-0 flex-1 truncate">{a.name}</span>
            </li>
          ))}
        </Rows>
      </Section>
      <Text>{t("channel.panel.note")}</Text>
      {ctx.me && !owner && members.some((m) => m.personId === ctx.me) && (
        // A member leaves: the list minus only themself, the one change the engine lets them make.
        <Button variant="danger" size="sm" onPress={() => void set(members.filter((m) => m.personId !== ctx.me))}>
          {t("channel.panel.leave")}
        </Button>
      )}
      {action.error && (
        <Text tone="error" role="alert">
          {action.error}
        </Text>
      )}
    </PanelBody>
  )
}

// ---------- Worktrees ----------
interface WorktreesTabProps {
  chatId: string
  ctx: ChatContext
  gitBase: string | null
  /** The agent working in the chat now, if one is. */
  workingAgentId: string | null
  onViewChanges: (agentId: string) => void
  onAskToResolve: (text: string) => void
  onOpenTerminal: (agentId: string) => void
  onOpenPr: () => void
  onNewWorktree: () => void
  onChanged: () => void
}

export function WorktreesTab({ chatId, ctx, gitBase, workingAgentId, onViewChanges, onAskToResolve, onOpenTerminal, onOpenPr, onNewWorktree, onChanged }: WorktreesTabProps) {
  const list = useResource(() => engine.panels.worktrees(chatId), ["chats"])
  const action = useAction()
  const [discard, setDiscard] = useState<string | null>(null)
  if (list.state.kind === "loading") return <Loading />
  if (list.state.kind === "failed") return <Failed detail={t("common.loadFailedHint")} onRetry={list.reload} />
  const worktrees = list.state.data
  const owner = ctx.chat ? owns(ctx.chat, ctx.me) : false
  const base = baseOf(worktrees, gitBase)
  const after = () => {
    list.reload()
    onChanged()
  }
  const join = async (agentId: string) => {
    await action.run("join", () => engine.panels.joinWorktree(chatId, agentId), { fallback: t("worktrees.failed") })
    after()
  }
  const drop = async (agentId: string) => {
    await action.run("discard", () => engine.panels.discardWorktree(chatId, agentId), { fallback: t("worktrees.failed") })
    after()
  }
  const working = (agentId: string | null) => workingAgentId !== null && workingAgentId === agentId
  const ready = worktrees.filter((w) => isAgents(w) && worktreeState(w, working(w.agentId)) === "stateReady").length
  if (worktrees.length === 0) return <Empty title={t("worktrees.empty")} hint={t("worktrees.emptyHint")} />
  return (
    <PanelBody>
      <Text>
        {t("worktrees.summary", { count: worktrees.length })}
        {ready > 0 && ` · ${t("worktrees.ready", { count: ready })}`}
      </Text>
      <Rows cards>
        <li className={WORKTREE}>
          <span className="inline-flex size-7 flex-none items-center justify-center rounded-row bg-control">
            <Folder size={16} aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <div className={cx("text-small", MONO)}>{base}</div>
            <Text as="div">{t("worktrees.channelOwn")}</Text>
          </div>
        </li>
        {worktrees.map((w) => {
          const state = worktreeState(w, working(w.agentId))
          const name = (w.agentId && ctx.agents.find((a) => a.id === w.agentId)?.name) || t("worktrees.channelOwn")
          const baseName = w.base ?? base
          const line = [name, t("worktrees.fromBase", { base: baseName }), w.ahead > 0 ? t("worktrees.ahead", { count: w.ahead }) : null, w.behind > 0 ? t("worktrees.behind", { count: w.behind }) : null].filter(Boolean)
          const agent = w.agentId
          return (
            <li key={w.path} className={WORKTREE}>
              {agent ? <AgentFace name={name} color={ctx.agents.find((a) => a.id === agent)?.color} position={agentPosition(ctx, agent)} size={28} /> : <Branch size={16} aria-hidden />}
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <div className={cx("min-w-0 truncate text-small", MONO)}>{w.branch}</div>
                <Text as="div">{line.join(" · ")}</Text>
                <div className="flex flex-wrap items-center gap-2 text-small">
                  <span className={cx("inline-flex items-center gap-1.5 before:size-1.5 before:rounded-full before:bg-current before:content-['']", STATE_TONE[state])}>{t(`worktrees.${state}`, { base: baseName })}</span>
                  <Delta added={w.added} removed={w.removed} />
                  <Text as="span">· {t("worktrees.files", { count: w.files })}</Text>
                </div>
                {agent && (
                  <Actions start>
                    <Button size="sm" onPress={() => onViewChanges(agent)}>
                      {t("worktrees.viewChanges")}
                    </Button>
                    {state === "stateConflict" && (
                      <Button size="sm" onPress={() => onAskToResolve(t("worktrees.askResolveText", { branch: w.branch, base: baseName }))}>
                        {t("worktrees.askResolve")}
                      </Button>
                    )}
                    {owner && state === "stateReady" && (
                      <Button size="sm" variant="primary" isDisabled={action.busy !== null} onPress={() => void join(agent)}>
                        {t("worktrees.join")}
                      </Button>
                    )}
                    <Menu
                      trigger={<IconButton icon={More} label={t("common.more")} />}
                      items={[
                        { id: "terminal", label: t("worktrees.openTerminal") },
                        { id: "pr", label: t("git.openPr") },
                        { id: "copy", label: t("worktrees.copyPath") },
                        ...(owner ? [{ id: "join", label: t("worktrees.joinInBase", { base: baseName }) }, { id: "discard", label: t("worktrees.discard"), danger: true }] : [])
                      ]}
                      onAction={(id) => {
                        if (id === "terminal") onOpenTerminal(agent)
                        else if (id === "pr") onOpenPr()
                        else if (id === "copy") void navigator.clipboard?.writeText(w.path).catch((e: unknown) => console.warn("copy", e))
                        else if (id === "join") void join(agent)
                        else if (id === "discard") setDiscard(agent)
                      }}
                    />
                  </Actions>
                )}
              </div>
            </li>
          )
        })}
      </Rows>
      <Text>{t("worktrees.ownerNote")}</Text>
      <Actions start>
        <Button size="sm" variant="ghost" onPress={onNewWorktree}>
          <Plus size={16} aria-hidden /> {t("worktrees.new")}
        </Button>
      </Actions>
      {action.error && (
        <Text tone="error" role="alert">
          {action.error}
        </Text>
      )}
      {discard && (
        <Choice
          title={t("worktrees.discardTitle")}
          body={t("worktrees.discardBody")}
          onClose={() => setDiscard(null)}
          answers={[
            { label: t("common.cancel"), variant: "ghost" },
            { label: t("worktrees.discard"), variant: "danger", run: () => void drop(discard) }
          ]}
        />
      )}
    </PanelBody>
  )
}

