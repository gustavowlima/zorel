// Spec 030 (D15): a minimal push to a person's paired phones for "Precisa de você" and "Sua vez". The notice carries
// only the reason word, never what the agent asked or did, nor any name.
import { Context, Effect } from "effect"
import { FetchHttpClient, HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import type { Repository } from "./db.ts"
import { accountOwner } from "./visibility.ts"

export type PushReason = "needs-you" | "your-turn"
type PushMessage = { readonly to: string; readonly title: string; readonly body: string }

const BODY: Record<PushReason, string> = { "needs-you": "Precisa de você", "your-turn": "Sua vez" }

// An Expo push token as the phone's expo-notifications hands it.
export const isPushToken = (t: unknown): t is string => typeof t === "string" && /^Expo(nent)?PushToken\[[A-Za-z0-9_-]{1,200}\]$/.test(t)

const noticesFor = (tokens: ReadonlyArray<string>, reason: PushReason): PushMessage[] => tokens.map((to) => ({ to, title: "Zorel", body: BODY[reason] }))

// A failure names the status, never the tokens.
const expoSend = (messages: ReadonlyArray<PushMessage>): Effect.Effect<void, { readonly message: string }> =>
  HttpClientRequest.post("https://exp.host/--/api/v2/push/send").pipe(
    HttpClientRequest.acceptJson,
    HttpClientRequest.bodyJsonUnsafe(messages),
    HttpClient.execute,
    Effect.flatMap(HttpClientResponse.filterStatusOk),
    Effect.timeout("30 seconds"),
    Effect.asVoid,
    Effect.provide(FetchHttpClient.layer)
  )

// The sender; tests swap it for a fake.
export const Push = Context.Reference<{ readonly send: (messages: ReadonlyArray<PushMessage>) => Effect.Effect<void, { readonly message: string }> }>("Push", { defaultValue: () => ({ send: expoSend }) })

// The one way a person hears from the server on their phone. runtime.ts calls it once per transition: a card waits for
// them ("needs-you", where every approval is announced) and a hand-off came back done ("your-turn"). The person is the
// chat's account owner (visibility.ts). Fire and forget: a slow or failing push never holds the turn; nothing is sent
// when they have no phone token.
export const notifyPerson = (store: Repository, chatId: string, reason: PushReason) =>
  Effect.gen(function* () {
    const tokens = yield* store.pushTokens(yield* accountOwner(store, chatId))
    if (!tokens.length) return
    const { send } = yield* Push
    yield* send(noticesFor(tokens, reason)).pipe(Effect.catch((e) => Effect.logWarning("push failed", e.message)), Effect.forkDetach({ startImmediately: true }))
  })
