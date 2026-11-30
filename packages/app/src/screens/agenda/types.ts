// The agenda's data shapes, read off the engine's typed calls so no component imports the contract (spec 036 D5).
import type { Engine } from "@zorel/client"

export type AgendaData = Awaited<ReturnType<Engine["agenda"]["list"]>>
export type AgendaItem = AgendaData["items"][number]
type AgendaPerson = NonNullable<AgendaItem["people"]>[number]
export type GoogleAccount = Awaited<ReturnType<Engine["agenda"]["google"]>>
export type GoogleClientInfo = Awaited<ReturnType<Engine["agenda"]["googleClient"]>>
