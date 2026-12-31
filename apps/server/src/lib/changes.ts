// Lists changed by anyone (ListChanged): the HTTP middleware publishes the ones a request changes, and the runtime the
// tasks it opens or reports (spec 027). Clients read the named list again.
import type { ListChanged, ThreadsChanged } from "@zorel/contracts/events"
import { Effect, PubSub } from "effect"

/** Only this person hears of it (http/rpc.ts). */
type OwnChanged = ListChanged & { list: "agenda" | "whatsapp"; personId: string }

export const changes = Effect.runSync(PubSub.sliding<ListChanged | ThreadsChanged | OwnChanged>(64))

// What a turn or a decision writes passes no HTTP middleware, so it says itself which lists to read again.
export const listsChanged = (...lists: ReadonlyArray<ListChanged["list"]>): Effect.Effect<void> => Effect.forEach(lists, (list) => PubSub.publish(changes, { list }), { discard: true })

// The tasks changed (one opened or reported by a turn): clients read the tasks again.
const TASKS: ListChanged = { list: "tasks" }
export const tasksChanged: Effect.Effect<void> = PubSub.publish(changes, TASKS).pipe(Effect.asVoid)

export const agendaChanged = (personId: string) => PubSub.publish(changes, { list: "agenda", personId }).pipe(Effect.asVoid)
export const whatsappChanged = (personId: string) => PubSub.publish(changes, { list: "whatsapp", personId }).pipe(Effect.asVoid)
