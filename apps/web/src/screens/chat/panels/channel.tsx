// What makes a chat a channel in the side panel (spec 030; apps/desktop/src/screens/chat/side/channel.rs): Members (a team
// server: the people with their roles, the agents; an owner ticks people in or out and changes roles, PUT the whole list)
// and Worktrees (the channel's own folder and each agent's copy: how far it is from its base, its diff stat and whether
// it would clash; owners join or discard an agent's copy, others read it).
import { engine } from "../../../engine"
import { t } from "@zorel/i18n"
import { AgentFace, Button, EmptyRow, IconButton, Menu, PersonAvatar, SearchField, SideGroup, cx, sideRowStyles } from "@zorel/ui"
import { Folder, Branch, More, Plus } from "@zorel/icons"
import { useState } from "react"
import { useResource } from "../../../state/resource"
import { useAction } from "./action"
import { useChatCtx } from "../chat-context"
import type { ChatContext } from "./context"
import { Choice } from "./overlays"
import { baseOf, isAgents, matches, owns, withMember, withRole, worktreeState, type Person } from "./rules"
import { Actions, Delta, MONO, PanelBody, Rows, Text } from "./ui"
import { Failed, Loading } from "../../../components/loaded"

const WORKTREE = "flex items-start gap-3 border-b border-border py-4 last:border-b-0"
// The state word is never alone: its dot takes the same colour.
const STATE_TONE: Record<string, string> = { stateReady: "text-fg-secondary", stateWorking: "text-success", stateConflict: "text-danger", stateIdle: "text-fg-muted" }

const personPosition = (ctx: ChatContext, id: string) => Math.max(0, ctx.people.findIndex((p) => p.id === id))
const agentPosition = (ctx: ChatContext, id: string) => Math.max(0, ctx.agents.findIndex((a) => a.id === id))

// ---------- Members ----------
export function MembersTab({ chatId, ctx, onChanged }: { chatId: string; ctx: ChatContext; onChanged: () => void }) {
  const action = useAction()
  const [query, setQuery] = useState("")
  const [adding, setAdding] = useState(false)
  const { actions } = useChatCtx()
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
  return (
    <PanelBody padded={false}>
      <SideGroup
        title={t("channel.panel.peopleHeading")}
        count={members.length}
        action={owner && <IconButton icon={Plus} size="sm" label={t("channel.panel.addPerson")} aria-expanded={adding} onPress={() => (setAdding((on) => !on), setQuery(""))} />}
      >
        {adding && (
          <div className="flex flex-col gap-1 pb-2">
            <SearchField fill autoFocus size="sm" label={t("channel.searchPeople")} value={query} onChange={setQuery} onKeyDown={(e) => e.key === "Escape" && setAdding(false)} />
            {candidates.length > 0 ? (
              <Rows>
                {candidates.map((p) => (
                  <li key={p.id}>
                    <button type="button" className={sideRowStyles.press} onClick={() => void set(withMember(members, p.id, true))}>
                      <PersonAvatar name={p.name} position={personPosition(ctx, p.id)} size={24} />
                      <span className="min-w-0 flex-1 truncate">{p.name}</span>
                      <Plus size={16} aria-hidden className="text-fg-muted" />
                    </button>
                  </li>
                ))}
              </Rows>
            ) : <Text className="py-1 text-small">{t("channel.panel.addHint")}</Text>}
          </div>
        )}
        <Rows>
          {members.map((m) => {
            const mine = m.personId === ctx.me
            const name = mine ? t("channel.panel.you") : nameOf(m.personId)
            return (
              <li key={m.personId} className={sideRowStyles.still}>
                <PersonAvatar name={nameOf(m.personId)} position={personPosition(ctx, m.personId)} size={24} />
                <span className="min-w-0 flex-1 truncate">{name}</span>
                <Text as="span" className="text-small">{m.role === "owner" ? t("channel.panel.owner") : t("channel.panel.member")}</Text>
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
              </li>
            )
          })}
        </Rows>
      </SideGroup>
      <SideGroup title={t("channel.panel.agentsHeading")} count={agents.length}>
        <Rows>
          {agents.map((a) => (
            <li key={a.id}>
              <button type="button" className={sideRowStyles.press} onClick={() => actions.openAgent(a.id)}>
                <AgentFace name={a.name} color={a.color} position={agentPosition(ctx, a.id)} size={24} />
                <span className="max-w-3/5 flex-none truncate">{a.name}</span>
                {a.title && <Text as="span" className="ml-auto min-w-0 truncate text-small">{a.title}</Text>}
              </button>
            </li>
          ))}
        </Rows>
      </SideGroup>
      <div className="flex flex-col items-start gap-3 px-4 py-3">
      <Text className="text-small">{t("channel.panel.note")}</Text>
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
      </div>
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
  if (worktrees.length === 0) return <div className="p-3"><EmptyRow title={t("worktrees.empty")} hint={t("worktrees.emptyHint")} /></div>
  return (
    <PanelBody>
      <Text>
        {t("worktrees.summary", { count: worktrees.length })}
        {ready > 0 && ` · ${t("worktrees.ready", { count: ready })}`}
      </Text>
      <Rows>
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
                      <Button size="sm" isDisabled={action.busy !== null} onPress={() => void join(agent)}>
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
            { label: t("common.cancel") },
            { label: t("worktrees.discard"), variant: "danger", run: () => void drop(discard) }
          ]}
        />
      )}
    </PanelBody>
  )
}

