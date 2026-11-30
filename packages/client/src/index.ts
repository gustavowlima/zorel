// The engine's client for a UI (spec 036 D5, D9). Effect lives here and nowhere in the components: a screen gets plain
// Promises and a stop function. How the bytes travel is a `Transport`: the Tauri shell's is IPC to the Rust process
// (the page cannot hold the engine's secret or put a header on a WebSocket); a browser build would bring its own.
import { ListChanged } from "@zorel/contracts/events"
import { createClient, type Transport } from "./client.ts"
import { agendaApi } from "./api/agenda.ts"
import { agentsApi } from "./api/agents.ts"
import { approvalsApi } from "./api/approvals.ts"
import { chatsApi } from "./api/chats.ts"
import { composerApi } from "./api/composer.ts"
import { onboardingApi } from "./api/onboarding.ts"
import { panelsApi } from "./api/panels.ts"
import { settingsBApi } from "./api/settings-b.ts"
import { memoryApi } from "./api/memory.ts"
import { projectsApi } from "./api/projects.ts"
import { routinesApi } from "./api/routines.ts"
import { settingsApi } from "./api/settings.ts"
import { tasksApi } from "./api/tasks.ts"
import { usageApi } from "./api/usage.ts"
import { workspacesApi } from "./api/workspaces.ts"

export type * from "./types.ts"
export type { ListChanged }

export { EngineError } from "./client.ts"
export type { Client, Method, RpcTag, Transport } from "./client.ts"

/** The client with the engine's typed endpoints: one file per domain in ./api, each owned by the screens that use it. */
export function createEngine(transport: Transport) {
  const client = createClient(transport)
  return {
    ...client,
    /** The lists that changed (any person, any device): read them again. Returns the stop function. */
    changes: (onChange: (item: ListChanged) => void) => client.stream("changes", undefined, ListChanged, onChange),
    agents: agentsApi(client),
    chats: chatsApi(client),
    tasks: tasksApi(client),
    agenda: agendaApi(client),
    routines: routinesApi(client),
    memory: memoryApi(client),
    projects: projectsApi(client),
    settings: settingsApi(client),
    usage: usageApi(client),
    approvals: approvalsApi(client),
    workspaces: workspacesApi(client),
    composer: composerApi(client),
    panels: panelsApi(client),
    settingsB: settingsBApi(client),
    onboarding: onboardingApi(client)
  }
}

export type Engine = ReturnType<typeof createEngine>

export { createWebTransport, UNAUTHORIZED_CLOSE } from "./web-transport.ts"
export type { SocketFactory, SocketLike, WebTransport, WebTransportOptions } from "./web-transport.ts"
