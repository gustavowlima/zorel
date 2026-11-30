// zorel_request_access: an agent asks for more access; the person's OK changes the agent, and the access lands in a
// turn of its own (a turn's tools are fixed when it starts).
import { splitModel } from "../engines.ts"
import { canSandbox } from "../engines/claude-sdk.ts"
import { type AccessAsk, accessChange, REQUEST_ACCESS_TOOL, sitesNote } from "../permissions.ts"
import { textResult } from "../tools.ts"
import { routeCall } from "./connectors.ts"
import type { TurnToolCtx, TurnToolModule } from "./context.ts"

const accessCall = async (ctx: TurnToolCtx, name: string, args: Record<string, unknown>) => {
  const { rt, chat, row, agent, step, finish } = ctx
  if (!agent) return routeCall(ctx, name, args) // only an agent has access to ask for
  const { store, run, askApproval, queueTurn, nameOf } = rt
  const servers = await run(store.mcpServersFor(chat.projectId))
  const ask: AccessAsk = { what: String(args.what ?? ""), level: typeof args.level === "string" ? args.level : undefined, hosts: args.hosts }
  const change = accessChange(agent, ask, servers)
  if (typeof change === "string") return textResult(change, true)
  const title = `${nameOf(agent)} asks to ${change.label}`
  const s = await step(title, name)
  // The card's preview is the text it shows: the reason, and for sites the list the person would be allowing.
  const card = [String(args.reason ?? "").slice(0, 2000), change.sites && `Sites: ${change.sites.join(", ")}`].filter(Boolean).join("\n\n")
  const outcome = await run(askApproval(chat, row, agent, s, { kind: "tool", tool: name, summary: title, args: card, cwd: null, about: { what: "zorel", tool: "access", change: change.phrase } }))
  if (outcome === "denied" || outcome === "expired") {
    await finish(s, "refused")
    return textResult("The user declined. Work with what you have, or ask them.", true)
  }
  // Applied to the agent as it is now, but only if that is still the change the card showed (its access or its list
  // of sites may have moved while the card waited): a different change must not land under the old words.
  const fresh = accessChange((await run(store.agent(agent.id))) ?? agent, ask, servers)
  if (typeof fresh === "string" || fresh.label !== change.label) {
    await finish(s, "refused")
    return textResult(typeof fresh === "string" ? `Not changed: ${fresh}` : "Not changed: the agent's access moved on while the card waited. Ask again with what you need now.", true)
  }
  await run(store.updateAgent(agent.id, { permissions: fresh.next, access: fresh.access }))
  await finish(s, "ok", change.label)
  // A turn's tools are fixed when it starts (the engine lists them once), so the access lands in a turn of its
  // own: queued now, it starts as soon as this one ends, without the person writing again.
  await run(queueTurn(chat, { who: agent, model: row.model, accountId: row.accountId, clientId: null, depth: row.depth }))
  // The sites reach a Claude Code session's sandbox; where there is none they change nothing, and the agent is told so.
  const note = change.sites && sitesNote(change.access, splitModel(row.model).provider, canSandbox())
  return textResult(`Granted: ${change.label}. ${note ? `${note} ` : ""}Zorel starts your next turn as soon as this one ends, with the access in place: end this turn now with one short line, then continue the task there.`)
}

export const access: TurnToolModule = { defs: [REQUEST_ACCESS_TOOL], handle: accessCall }
