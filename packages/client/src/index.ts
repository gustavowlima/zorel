// The engine's client for a UI (spec 036 D5, D9). Effect lives here and nowhere in the components: a screen gets plain
// Promises and a stop function. How the bytes travel is a `Transport`: the Tauri shell's is IPC to the Rust process
// (the page cannot hold the engine's secret or put a header on a WebSocket); a browser build would bring its own.
import { ASK_TOOL_NAME, ListChanged, ThreadsChanged } from "@zorel/contracts/events"
import { createClient, type Transport } from "./client.ts"
import { agendaApi } from "./api/agenda.ts"
import { agentsApi } from "./api/agents.ts"
import { approvalsApi } from "./api/approvals.ts"
import { chatsApi } from "./api/chats.ts"
import { composerApi } from "./api/composer.ts"
import { onboardingApi } from "./api/onboarding.ts"
import { panelsApi } from "./api/panels.ts"
import { settingsBApi } from "./api/settings-b.ts"
import { vaultApi } from "./api/vault.ts"
import { memoryApi } from "./api/memory.ts"
import { artifactFoldersApi } from "./api/artifact-folders.ts"
import { artifactsApi } from "./api/artifacts.ts"
import { commentsApi } from "./api/comments.ts"
import { refsApi } from "./api/refs.ts"
import { projectsApi } from "./api/projects.ts"
import { routinesApi } from "./api/routines.ts"
import { settingsApi } from "./api/settings.ts"
import { tasksApi } from "./api/tasks.ts"
import { usageApi } from "./api/usage.ts"
import { workspacesApi } from "./api/workspaces.ts"

export type * from "./types.ts"
export type { ListChanged, ThreadsChanged }
/** The tool name of a question the agent asks the person: screens compare a step's tool with it (they never import the contracts). */
export { ASK_TOOL_NAME }
/** Spec 042: the New agent modal's templates (data only; screens never import the contracts). */
export { AGENT_TEMPLATES, TEMPLATE_CATEGORIES } from "@zorel/contracts"
/** Spec 048: the address a saved login is for, read the way the server reads it. */
export { loginOrigin } from "@zorel/contracts"
/** The token budget's periods and the start of each (the engine's reservations and Usage's pace read the same calendar). */
export { BUDGET_PERIODS, type BudgetPeriod, periodStart } from "@zorel/contracts/budget"

/** Spec 043: what a file is and the caps of a sheet preview (pure data; screens and viewers never import the contracts). */
export { MAX_FOLDER_DEPTH } from "./api/artifact-folders.ts"
export { artifactBytesPath, artifactThumbPath, artifactUploadPath, groupByDate, type ArtifactQuery, type DateGroupKey } from "./api/artifacts.ts"
/** Spec 044: references between artifacts (an address, never content). */
export { ArtifactRef, MAX_RESOLVE, previewPath, REF_STATES, type RefState, type ResolvedRef, type UsedIn } from "@zorel/contracts/refs"
/** Spec 044: comments (the model and rules are @zorel/comment-core; the store is what a panel reads). */
export { commentError } from "./api/comments.ts"
export { COALESCE_MS, createCommentStore, RETRY_MS, type CommentApi, type CommentFilter, type CommentSnapshot, type CommentStore, type PushThreads } from "./comment-store.ts"
export { Anchor, Author, COMMENT_ERRORS, MAX_BODY, MAX_QUOTE, MAX_THREADS, type Comment, type CommentError, type InboxEntry, type MentionRef, type Thread, type ThreadStatus } from "@zorel/contracts/comments"
export { kindOfFile, type ContentKind } from "@zorel/contracts/content-kind"
export { SHEET_LIMITS, type SheetPreview } from "@zorel/contracts/files"

/** Spec 045: the live room of an artifact (a Yjs document and its awareness over one binary socket). */
export { joinRoom, webLiveBridge, type JoinedRoom, type JoinOptions, type LiveAwareness, type LiveBridge, type LiveEvent, type LiveSocket, type LiveStatus } from "./live.ts"

export { EngineError } from "./client.ts"
export type { Client, Method, RpcTag, Transport } from "./client.ts"
export { isStatusLine } from "./web-transport.ts"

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
    /** Spec 048: the saved logins agents may sign in with. */
    vault: vaultApi(client),
    onboarding: onboardingApi(client),
    artifacts: artifactsApi(client),
    /** Spec 044 folders of the Artefatos screen. */
    folders: artifactFoldersApi(client),
    refs: refsApi(client),
    /** Spec 044 comments: threads anchored to a place, replies, resolve, the inbox. */
    comments: commentsApi(client),
    /** The comment threads that changed (no content: read the thread again). Same stream as `changes`; returns the stop function. */
    threadChanges: (onChange: (item: ThreadsChanged) => void) => client.stream("changes", undefined, ThreadsChanged, onChange),
  }
}

export type Engine = ReturnType<typeof createEngine>

export { createWebTransport, UNAUTHORIZED_CLOSE } from "./web-transport.ts"
export type { SocketFactory, SocketLike, WebTransport, WebTransportOptions } from "./web-transport.ts"
