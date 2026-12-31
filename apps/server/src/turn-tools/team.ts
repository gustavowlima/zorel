// The team (team.ts): reading is free; creating or changing an agent is always a proposal the person approves.
import { Effect } from "effect"
import { type Agent, isTeammate } from "@zorel/contracts"
import type { AgentOverride, ProposalOf } from "@zorel/contracts/events"
import { Actions, changed } from "#server/access/audit"
import { answerSetting } from "#server/runtime/chat-model"
import { handleOf } from "#server/memory/context"
import { cardText, TOO_LARGE } from "../engines/policy"
import { createInputs, findAgent, listText, narrower, proposalText, readText, TEAM_TOOLS, updateInput, withOverride } from "#server/agents/team"
import { textResult } from "#server/connectors/tools"
import { listsChanged } from "#server/lib/changes"
import type { TurnToolCtx, TurnToolModule } from "./context"

const teamCall = Effect.fnUntraced(function* ({ rt, chat, row, agent, person, keep, step, finish, onWrite }: TurnToolCtx, name: string, args: Record<string, unknown>) {
  const { store, audit, statuses, waitFor, turnAccess, nameOf } = rt
  const all = yield* store.agents()
  const visible = all.filter(isTeammate) // the whole workspace's team
  // What it proposes is never above its own access: a chat set wider lets it work there, not hand that level on.
  const callerSetting = answerSetting(chat, agent ?? chat)
  const caller = { model: callerSetting.model, effort: callerSetting.effort, access: narrower(turnAccess(agent, row), agent?.access ?? "workspace") }
  const working = (id: string) => [...statuses.values()].some((st) => st.agentId === id && (st.state === "running" || st.state === "waiting"))
  if (name === "zorel_list_agents") return textResult(listText(visible, working, (id) => chat.agentIds.includes(id)))
  const target = name === "zorel_create_agent" ? undefined : findAgent(visible, args.agent)
  if (name !== "zorel_create_agent" && !target) return textResult(`No agent "${String(args.agent ?? "")}" here. Call zorel_list_agents.`, true)
  if (name === "zorel_read_agent") return textResult(readText(target!))
  // Create or update: check, show the proposal card, write only on the person's OK.
  // `of`: the same proposal as data (the web words its title and fills the card's form from it); `names`: who
  // it's about, as the step's detail.
  let proposal: { title: string; text: string; fields: Record<string, unknown>; of: ProposalOf; names: string; apply: (overrides: ReadonlyArray<AgentOverride>) => Effect.Effect<Agent[]> }
  try {
    if (name === "zorel_create_agent") {
      const inputs = createInputs(args, caller, yield* store.mcpServersFor(chat.projectId, person))
      // On the card: the profile, what it may reach, its first task and why (the preview reads these lines).
      const fieldsOf = ({ permissions, notes, ...input }: (typeof inputs)[number]) => ({
        ...input,
        web: permissions.web,
        browser: permissions.browser,
        connectors: notes.connectors || undefined,
        reason: notes.reason || undefined
      })
      proposal = {
        title: inputs.length === 1 ? `${nameOf(agent)} proposes a new agent: ${inputs[0]!.name}` : `${nameOf(agent)} proposes a team of ${inputs.length}: ${inputs.map((i) => i.name).join(", ")}`,
        // One card for the whole team: each profile under its name.
        text: inputs.length === 1 ? proposalText(fieldsOf(inputs[0]!)) : inputs.map((i) => `## ${i.name}\n${proposalText({ ...fieldsOf(i), name: undefined })}`).join("\n\n"),
        fields: {},
        of: {
          kind: "create",
          agents: inputs.map((i) => ({ name: i.name, title: i.title, description: i.description, instructions: i.instructions, model: i.model, access: i.access, permissions: i.permissions, reason: i.notes.reason }))
        },
        names: inputs.map((i) => i.name).join(", "),
        // What the person set on the card (its AI, its powers) goes in as each agent is created.
        apply: Effect.fnUntraced(function* (overrides) {
          const made: Agent[] = []
          for (const [i, proposed] of inputs.entries()) {
            const { notes: _notes, ...input } = withOverride(proposed, overrides[i])
            made.push(yield* store.createAgent(input, nameOf(agent)))
          }
          // Spec 041/042: they join the place they were proposed in: the project's crew, else this channel.
          const project = chat.projectId ? (yield* store.project(chat.projectId)) : undefined
          if (project) (yield* store.updateProject(project.id, { agentIds: [...project.agentIds, ...made.map((a) => a.id)] }))
          else (yield* store.updateChat(chat.id, { agentIds: [...((yield* store.chat(chat.id)) ?? chat).agentIds, ...made.map((a) => a.id)] })) // who is in it now: the card may have waited
          return made
        })
      }
    } else {
      const changes = updateInput(args, target!, caller.access)
      proposal = {
        title: `${nameOf(agent)} proposes changes to ${target!.name}`,
        text: proposalText(changes),
        fields: changes,
        of: { kind: "update", name: target!.name },
        names: target!.name,
        apply: () => Effect.map(store.updateAgent(target!.id, changes, nameOf(agent)), (updated) => [updated!])
      }
    }
  } catch (e) {
    return textResult(e instanceof Error ? e.message : String(e), true)
  }
  const card = cardText(proposal.text)
  if (!card) return textResult(TOO_LARGE, true)
  const s = yield* step(proposal.title, name, proposal.names)
  const { outcome, reason: change, overrides } = yield* waitFor(chat, row, agent, s, { kind: "tool", tool: name, summary: proposal.title, args: card, cwd: null, params: { of: proposal.of, text: proposal.text }, proposal: proposal.of, about: { what: "zorel", tool: "agents" } }, null)
  if (outcome === "denied" || outcome === "expired") {
    keep({ tool: name, args: "", status: "refused", result: "", detail: proposal.names })
    yield* finish(s, "refused")
    // Declined with words: a change to make, so propose again.
    if (change) return textResult(`The user wants changes to this proposal: "${change}". Revise it accordingly and propose again with zorel_create_agent (a team if they ask for one). Don't ask first.`, true)
    return textResult("The user declined this proposal. Don't propose the same thing again unless they ask. Ask in one short line what to change (the roles, how many, the access), and don't suggest using an agent they already have instead.", true)
  }
  // What the card would replace was changed by the person while it waited: theirs stays.
  const now = target && (yield* store.agent(target.id))
  if (target && (!now || Object.keys(proposal.fields).some((k) => now[k as keyof Agent] !== target[k as keyof Agent]))) {
    yield* finish(s, "refused")
    return textResult(`Not changed: ${target.name} changed since you proposed this. Read it again with zorel_read_agent and propose again only if it's still needed.`, true)
  }
  onWrite()
  const done = yield* proposal.apply(overrides)
  // Every open screen learns of them now: the new names, their faces and mentions, and who is in this chat or project.
  yield* listsChanged("agents", ...(name === "zorel_create_agent" ? [chat.projectId ? ("projects" as const) : ("chats" as const)] : []))
  // Recorded as the agent's change (the person approved it).
  const actor = { type: "agent" as const, id: agent?.id ?? "assistant" }
  for (const d of done)
    yield* name === "zorel_create_agent"
        ? audit.record(Actions.agentCreated, { target: d, after: { name: d.name, model: d.model, access: d.access }, actor })
        : audit.record(Actions.agentUpdated, { target: d, ...changed(target!, d, Object.keys(proposal.fields)), actor })
  const out =
    name === "zorel_create_agent"
      ? `Created ${done.map((d) => `${d.name} (@${handleOf(d)}, id ${d.id})`).join(", ")}. Mention them to give them work.`
      : `Updated ${done[0]!.name}.`
  keep({ tool: name, args: "", status: "ok", result: out, detail: done.map((d) => d.name).join(", ") })
  yield* finish(s, "ok", out)
  return textResult(out)
})

export const team: TurnToolModule = { defs: TEAM_TOOLS, handle: teamCall }
