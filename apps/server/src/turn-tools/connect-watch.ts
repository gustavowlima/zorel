// Waits for a service the person is connecting in Settings, then queues the agent's next turn (turn-tools/access.ts).
import { connectorsNamed } from "@zorel/contracts/connector-name"
import { Cause, Effect } from "effect"
import { isSignedIn } from "#server/connectors/oauth"
import type { TurnToolCtx } from "./context"

const CONNECT_EVERY = 3_000
const CONNECT_FOR = 30 * 60_000

/** Looks every few seconds, for up to half an hour, for the service among this chat's enabled connectors; when it is there (and signed in to, if it takes a sign-in), queues the agent's next turn.
 * HACK: polling, in memory, because no change event exists for connectors (`ListChanged` has no such list), so a restart drops the wait.
 * Replace with an event when connector changes are published: add the list to `ListChanged` and subscribe to `changes` here. */
export function watchConnect({ rt, chat, row, agent, person }: Pick<TurnToolCtx, "rt" | "chat" | "row" | "agent" | "person">, service: string): void {
  const until = Date.now() + CONNECT_FOR
  const watch = Effect.gen(function* () {
    for (;;) {
      yield* Effect.sleep(CONNECT_EVERY)
      const servers = yield* rt.store.mcpServersFor(chat.projectId, person)
      if (connectorsNamed(servers.filter((x) => x.enabled && (x.auth !== "oauth" || isSignedIn(rt.secrets, x.id, person))), service).length > 0) {
        yield* rt.queueTurn(chat, { who: agent, model: row.model, accountId: row.accountId, clientId: null, depth: row.depth, outside: row.outside, personId: row.personId })
        return
      }
      if (Date.now() >= until) return
    }
  }).pipe(Effect.catchCause((cause) => Effect.logError("connect watch", Cause.pretty(cause))))
  Effect.runFork(watch) // a fiber of its own: it outlives the tool call that asked for it and ends by itself
}
