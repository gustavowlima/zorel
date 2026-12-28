// The Tasks screen's data shapes, read off the engine's typed calls so no component imports the contract (spec 036 D5).
import type { Engine } from "@zorel/client"

type Item<T extends () => Promise<readonly unknown[]>> = Awaited<ReturnType<T>>[number]

export type Task = Item<Engine["tasks"]["open"]>
export type Approval = Item<Engine["tasks"]["approvals"]>
export type Chat = Item<Engine["tasks"]["chats"]>
export type Project = Item<Engine["tasks"]["projects"]>
export type Routine = Item<Engine["tasks"]["routines"]>
export type Suggestion = Item<Engine["tasks"]["suggestions"]>
export type Wait = Item<Engine["tasks"]["runningWaits"]>
export type Agent = Item<Engine["agents"]["list"]>
export type ChatStatus = Parameters<Parameters<Engine["tasks"]["statuses"]>[0]>[0]
export type NewTask = Parameters<Engine["tasks"]["create"]>[0]
