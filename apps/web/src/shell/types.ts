// The engine's shapes as the shell reads them. Derived from the typed client, so no component imports the contract.
import type { engine } from "../engine"

type Engine = typeof engine
type Item<T extends () => Promise<ReadonlyArray<unknown>>> = Awaited<ReturnType<T>>[number]

export type Chat = Item<Engine["workspaces"]["chats"]>
export type Project = Item<Engine["workspaces"]["projects"]>
export type Team = Item<Engine["workspaces"]["teams"]>
export type ModelInfo = Item<Engine["workspaces"]["models"]>
export type Routine = Item<Engine["workspaces"]["routines"]>
export type Agent = Item<Engine["agents"]["list"]>
export type Approval = Item<Engine["approvals"]["open"]>
export type Task = Item<Engine["approvals"]["openTasks"]>
export type DiaryEntry = Item<Engine["approvals"]["diary"]>
export type UncertainStep = Item<Engine["approvals"]["uncertainSteps"]>
export type Today = Awaited<ReturnType<Engine["workspaces"]["today"]>>
export type RoutineRun = Today["needs"][number]
export type ChatStatus = Parameters<Parameters<Engine["workspaces"]["watchStatuses"]>[0]>[0]
export type Statuses = ReadonlyMap<string, ChatStatus>
