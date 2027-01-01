// A voice message → its words, heard by the same model as a dictation, on this computer. The recording itself is kept nowhere.
// What can't be heard (no model, too long, a song) stays a label, as photos do.
import { Effect } from "effect"
import type { Repository } from "#server/db"
import { samplesOfOpus } from "#server/speech/opus"
import { Speech } from "#server/speech/recording"
import type { Link } from "./program"
import { PACE, TEXT_MAX } from "./rules"

const LONGEST_MS = 10 * 60_000
const WAITING = 5 // recordings of one conversation at once: a contact who sends a hundred must not keep the computer busy

export interface Recording { readonly numberId: string; readonly conversationId: string; readonly chat: string; readonly id: string }

export const makeVoice = (store: Repository, root: string, moved: (numberId: string) => Effect.Effect<void>) =>
  Effect.gen(function* () {
    const scope = yield* Effect.scope
    const speech = yield* Speech
    const states = new Map<string, Map<string, "now" | "failed">>() // conversation → message, until the server restarts
    const waiting = (conversationId: string) => [...(states.get(conversationId)?.values() ?? [])].filter((s) => s === "now").length

    return {
      /** Starts hearing it, when there is a model for that; false: there is none. */
      hear: (link: Link, { numberId, conversationId, chat, id }: Recording) =>
        Effect.gen(function* () {
          const model = yield* speech.ready(store, root)
          if (!model) return false
          const mine = states.get(conversationId) ?? new Map<string, "now" | "failed">()
          if (mine.get(id) === "now" || waiting(conversationId) >= WAITING) return true
          states.set(conversationId, mine.set(id, "now"))
          yield* Effect.gen(function* () {
            const file = yield* link.audio(chat, id)
            const samples = yield* Effect.tryPromise(() => samplesOfOpus(file, LONGEST_MS))
            const text = (yield* speech.hear(root, model, samples)).slice(0, TEXT_MAX)
            if (text) yield* store.heardWhatsapp(conversationId, id, text)
            return text !== ""
          }).pipe(
            Effect.timeout(PACE.hearMs),
            Effect.catchCause(() => Effect.as(Effect.logWarning("whatsapp: a voice message couldn't be heard"), false)), // never the cause: it can hold an address
            Effect.flatMap((heard) => Effect.sync(() => void (heard ? mine.delete(id) : mine.set(id, "failed")))),
            Effect.andThen(moved(numberId)),
            Effect.forkIn(scope)
          )
          return true
        }),
      /** Where the message is; null: nobody tried, or its words are there. */
      stateOf: (conversationId: string, id: string) => states.get(conversationId)?.get(id) ?? null,
      hearing: (conversationId: string) => waiting(conversationId) > 0
    }
  })
