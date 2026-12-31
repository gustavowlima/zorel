// zorel_request_access: an agent asks for more access; the person's OK changes the agent, and the access lands in a
// turn of its own (a turn's tools are fixed when it starts).
import { Effect } from "effect"
import { splitModel } from "../engines"
import { canSandbox } from "../engines/claude-sdk"
import { type AccessAsk, type AccessOutcome, accessChange, REQUEST_ACCESS_TOOL, sitesNote } from "#server/access/permissions"
import { textResult } from "#server/connectors/tools"
import { listsChanged } from "#server/lib/changes"
import { watchConnect } from "./connect-watch"
import { routeCall } from "./connectors"
import type { TurnToolCtx, TurnToolModule } from "./context"

/** Why a change the card showed no longer applies, in words for the model. */
const whyNot = (fresh: AccessOutcome): string =>
  fresh._tag === "refused" ? fresh.why
  : fresh._tag === "missing" ? `${fresh.service} was removed.`
  : "the agent's access moved on while the card waited. Ask again with what you need now."

/** The approval tool when a service is not connected at all: the chat draws it as a Connect card. */
export const CONNECT_TOOL = "zorel_connect"

const accessCall = Effect.fnUntraced(function* (ctx: TurnToolCtx, name: string, args: Record<string, unknown>) {
  const { rt, chat, row, agent, person, step, finish } = ctx
  if (!agent) return yield* routeCall(ctx, name, args) // only an agent has access to ask for
  const { store, askApproval, queueTurn, nameOf } = rt
  const servers = yield* store.mcpServersFor(chat.projectId, person)
  const ask: AccessAsk = { what: String(args.what ?? ""), level: typeof args.level === "string" ? args.level : undefined, hosts: args.hosts }
  const change = accessChange(agent, ask, servers)
  if (change._tag === "refused") return textResult(change.why, true)
  // Not connected at all: a Connect card (an approval for tool "zorel_connect", summary = the service's name) waits for the person.
  if (change._tag === "missing") return yield* connectCall(ctx, change.service, String(args.reason ?? ""))
  const title = `${nameOf(agent)} asks to ${change.label}`
  const s = yield* step(title, name)
  // The card's preview is the text it shows: the reason, and for sites the list the person would be allowing.
  const card = [String(args.reason ?? "").slice(0, 2000), change.sites && `Sites: ${change.sites.join(", ")}`].filter(Boolean).join("\n\n")
  const outcome = yield* askApproval(chat, row, agent, s, { kind: "tool", tool: name, summary: title, args: card, cwd: null, params: args, about: { what: "zorel", tool: "access", change: change.phrase } })
  if (outcome === "denied" || outcome === "expired") {
    yield* finish(s, "refused")
    return textResult("The user declined. Work with what you have, or ask them.", true)
  }
  // Applied to the agent as it is now, but only if that is still the change the card showed (its access or its list
  // of sites may have moved while the card waited): a different change must not land under the old words.
  const fresh = accessChange((yield* store.agent(agent.id)) ?? agent, ask, yield* store.mcpServersFor(chat.projectId, person))
  if (fresh._tag !== "change" || fresh.label !== change.label) {
    yield* finish(s, "refused")
    return textResult(`Not changed: ${whyNot(fresh)}`, true)
  }
  yield* store.updateAgent(agent.id, { permissions: fresh.next, access: fresh.access })
  yield* listsChanged("agents")
  yield* finish(s, "ok", change.label)
  // A turn's tools are fixed when it starts (the engine lists them once), so the access lands in a turn of its
  // own: queued now, it starts as soon as this one ends, without the person writing again.
  yield* queueTurn(chat, { who: agent, model: row.model, accountId: row.accountId, clientId: null, depth: row.depth, outside: row.outside, personId: row.personId })
  // The sites reach a Claude Code session's sandbox; where there is none they change nothing, and the agent is told so.
  const note = change.sites && sitesNote(change.access, splitModel(row.model).provider, canSandbox())
  return textResult(`Granted: ${change.label}. ${note ? `${note} ` : ""}Zorel starts your next turn as soon as this one ends, with the access in place: end this turn now with one short line, then continue the task there.`)
})

/** The person connects the service (in Settings) or says not now; either way this turn ends and they ask again once it's there. */
const connectCall = Effect.fnUntraced(function* ({ rt, chat, row, agent, person, step, finish }: TurnToolCtx, service: string, reason: string) {
  const s = yield* step(`Connect ${service}`, CONNECT_TOOL)
  const outcome = yield* rt.askApproval(chat, row, agent, s, { kind: "tool", tool: CONNECT_TOOL, summary: service.slice(0, 500), args: reason.slice(0, 2000), cwd: null, params: { service, reason } })
  if (outcome !== "approved") {
    yield* finish(s, "refused")
    return textResult(`The user isn't connecting ${service} now. Don't ask about it again: in one short line, say what you can do without it.`, true)
  }
  yield* finish(s, "ok", service)
  watchConnect({ rt, chat, row, agent, person }, service)
  return textResult(`The user is connecting ${service} in Settings. End this turn now with one short line; Zorel starts your next turn by itself once it's connected, and you continue the task there.`)
})

export const access: TurnToolModule = { defs: [REQUEST_ACCESS_TOOL], handle: accessCall }
