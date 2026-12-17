// Lists changed by anyone (ListChanged): the HTTP middleware publishes the ones a request changes, and the runtime the
// tasks it opens or reports (spec 027). Clients read the named list again.
import type { ListChanged, ThreadsChanged } from "@zorel/contracts/events"
import { Effect, PubSub } from "effect"

export const changes = Effect.runSync(PubSub.sliding<ListChanged | ThreadsChanged>(64))

// The tasks changed (one opened or reported by a turn): clients read the tasks again.
const TASKS: ListChanged = { list: "tasks" }
export const tasksChanged: Effect.Effect<void> = PubSub.publish(changes, TASKS).pipe(Effect.asVoid)
