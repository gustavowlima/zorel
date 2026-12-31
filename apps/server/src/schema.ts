// Database schema (Drizzle). Mirrors the tables the MVP created with hand-written SQL, column by column,
// so the existing database is adopted without copying (see migrate.ts). Changed something here? `bun run db:generate`.
import type { AccountUsage, AgentPermissions, AgentWorktree, FailoverTarget, FileChange, FlowGraph, RoutineDelivery, RoutineSchedule, RoutineWatch, Switch, TaskCheck } from "@zorel/contracts"
import type { SelectionContext } from "@zorel/contracts/artifacts"
import type { Phrase, ProposalOf } from "@zorel/contracts/events"
import { sql } from "drizzle-orm"
import type { TaskQuestion } from "./runtime/tasks"
import { type AnySQLiteColumn, check, index, integer, primaryKey, real, sqliteTable, text, unique, uniqueIndex } from "drizzle-orm/sqlite-core"

// Provider accounts (ARCHITECTURE §6.1). Subscription logins live in `home` (a CLI config folder);
// Zorel never reads the token inside it. `identity` is what the CLI reports (e-mail, plan), for display.
export const providerAccounts = sqliteTable("provider_accounts", {
  id: text().primaryKey(),
  label: text().notNull(),
  kind: text({ enum: ["subscription", "api-key"] }).notNull(),
  provider: text().notNull(), // subscription: claude | codex | antigravity; api-key: anthropic | openai | openrouter…
  home: text(), // null: the CLI's own default login (Claude only; Codex always gets a Zorel-owned folder)
  secret: text(), // api-key: keychain entry name; the value never touches the database
  baseUrl: text("base_url"),
  identity: text(),
  // Failover (ARCHITECTURE §6.1): a subscription that hit its limit waits until this time (epoch ms).
  limitedUntil: integer("limited_until"),
  usage: text({ mode: "json" }).$type<AccountUsage>(), // the last limit reading
  createdAt: integer("created_at").notNull()
})

export const projects = sqliteTable("projects", {
  id: text().primaryKey(),
  name: text().notNull(),
  brief: text().notNull().default(""),
  path: text(), // workspace folder on disk (ARCHITECTURE §9.1); null: agents work in an empty Zorel folder
  position: integer(), // manual order in the sidebar; null: not placed yet (newest first, above the placed ones)
  agentIds: text("agent_ids", { mode: "json" }).$type<ReadonlyArray<string>>().notNull().default([]), // who joins a new chat here
  teamIds: text("team_ids", { mode: "json" }).$type<ReadonlyArray<string>>().notNull().default([]), // teams whose members join it too
  // On a team server (spec 014): its agents sign in to sites once for everyone in the project, not once per person.
  sharedBrowser: integer("shared_browser", { mode: "boolean" }).notNull().default(false),
  color: text(), // its folder's: a named hue or "#rrggbb" (contracts AgentColor); null: none
  createdAt: integer("created_at").notNull()
})

export const agents = sqliteTable("agents", {
  id: text().primaryKey(),
  // HACK: unused since spec 041 (agents have no scope; they act where a channel or a project crew holds them). Kept
  // because dropping a foreign-key column rebuilds the table, and DROP TABLE inside the migration transaction cascades
  // into turns, routines and tasks. Drop it when the agents table is rebuilt for another reason with that handled.
  projectId: text("project_id").references(() => projects.id, { onDelete: "cascade" }),
  name: text().notNull(),
  title: text().notNull().default(""), // the role in a few words ("Team lead"), shown by the name
  description: text().notNull().default(""), // what it does, one sentence: other agents read it to hand work over
  instructions: text().notNull().default(""),
  model: text().notNull(),
  accountId: text("account_id"), // null: the default account of the model's provider
  effort: text({ enum: ["low", "medium", "high", "max"] }), // null: the model's default
  failover: text({ mode: "json" }).$type<ReadonlyArray<FailoverTarget>>().notNull().default([]), // alternatives in order (§6.1)
  access: text({ enum: ["workspace", "ask", "full"] }).notNull().default("workspace"), // §9.2, chosen only by you
  permissions: text({ mode: "json" }).$type<AgentPermissions>().notNull().default({ web: true, browser: true, grants: {}, always: [] }),
  builtin: text({ enum: ["installer", "meetings"] }), // Zorel's own hidden agents: the Installer (spec 017) and the one that handles what comes out of meetings (a Zorel specialist; not the general "zorel" agent spec 042 dropped)
  archivedAt: integer("archived_at"), // archived: answers no one, out of lists; history kept
  tokenBudget: integer("token_budget"), // tokens (input + output) per budgetPeriod; null or 0: none
  budgetPeriod: text("budget_period", { enum: ["day", "week", "month"] }).notNull().default("month"), // the calendar period the budget counts over
  replyTokens: integer("reply_tokens"), // one reply's token limit; null: none
  memory: text({ enum: ["auto", "ask", "read"] }).notNull().default("ask"), // what it does with what it learns
  knowledge: text({ enum: ["write", "read", "none"] }).notNull().default("read"), // its access to the pages (new agents: "write", set by createAgent)
  color: text(), // a named hue or "#rrggbb" (contracts AgentColor); null: the hue of its place in the agents' order
  createdAt: integer("created_at").notNull()
})

// Every saved state of an agent's profile (phase 4: versions and restore). n counts up per agent; `by` is who
// made the change ("you", or the proposing agent's name). Restoring writes the old profile as a new version.
export const agentVersions = sqliteTable("agent_versions", {
  id: text().primaryKey(),
  agentId: text("agent_id").notNull().references(() => agents.id, { onDelete: "cascade" }),
  n: integer().notNull(),
  profile: text({ mode: "json" }).$type<AgentProfile>().notNull(),
  by: text().notNull(),
  at: integer().notNull()
})
export type AgentProfile = {
  name: string
  title: string
  description: string
  instructions: string
  model: string
  accountId: string | null
  effort: "low" | "medium" | "high" | "max" | null
  failover: ReadonlyArray<FailoverTarget>
  access: "workspace" | "ask" | "full"
  permissions?: AgentPermissions // absent in versions saved before permissions existed
  memory?: "auto" | "ask" | "read" // absent in versions saved before them
  knowledge?: "write" | "read" | "none"
}

// Earlier texts of a memory or skill (each edit or approved improvement keeps the one before), newest first.
export const memoryVersions = sqliteTable("memory_versions", {
  id: text().primaryKey(),
  memoryId: text("memory_id").notNull().references(() => memories.id, { onDelete: "cascade" }),
  title: text().notNull(),
  text: text().notNull(),
  by: text().notNull(),
  at: integer().notNull()
})

export const chats = sqliteTable("chats", {
  id: text().primaryKey(),
  projectId: text("project_id").references(() => projects.id, { onDelete: "cascade" }),
  // Who started it (spec 014): outside a project only they see it. "local" on the desktop; null for chats made before.
  ownerId: text("owner_id"),
  title: text().notNull(),
  model: text().notNull(),
  modelPinned: integer("model_pinned", { mode: "boolean" }).notNull().default(false), // the whole chat uses `model` (true); false: each agent its own
  accountId: text("account_id"), // the lead's account; null: the default one
  effort: text({ enum: ["low", "medium", "high", "max"] }), // the lead's; null: the model's default
  access: text({ enum: ["workspace", "ask", "full"] }), // the chat's level for every agent in it; null: each agent's own
  summary: text().notNull().default(""),
  summaryUntil: integer("summary_until").notNull().default(0),
  learnedUntil: integer("learned_until").notNull().default(0), // `at` of the last message learned from (a quiet chat learns before it summarizes)
  position: integer(), // manual order inside its group (project or General); null: by recent activity, above the placed ones
  worktree: text(), // a git worktree of the project the chat works in (its own branch); null: the project folder
  // Agents of this chat with a worktree of their own (spec 016: a second writer at work in the same folder at once):
  // agent id → its folder and branch, until the person merges or discards it.
  agentWorktrees: text("agent_worktrees", { mode: "json" }).$type<Readonly<Record<string, AgentWorktree>>>().notNull().default({}),
  resumeAt: integer("resume_at"), // every route hit its usage limit: the chat continues by itself at this time (null: no)
  hidden: integer({ mode: "boolean" }).notNull().default(false), // a screen's own conversation (the Builder's): not in the chats list
  // Spec 030: a channel is private (only its creator) or shared (the people in chat_people). Shared only on a team server.
  visibility: text({ enum: ["private", "shared"] }).notNull().default("private"),
  // A task an agent started (zorel_start_task): the chat its result goes back to, until it does (then null), and
  // the agent that asked (null: the chat's assistant).
  taskOf: text("task_of").references((): AnySQLiteColumn => chats.id, { onDelete: "set null" }),
  taskBy: text("task_by"),
  // The last question this task's agent sent to the agent that gave it (spec 055): the asker's turn that answers it
  // (null: none pending) and how many went that way. null: none yet.
  taskQuestion: text("task_question", { mode: "json" }).$type<TaskQuestion>(),
  // Spec 058: the turn that started this task (tasks of one turn report back together) and the message its report is.
  taskTurn: text("task_turn"),
  taskReport: text("task_report"),
  // The chat a task came from, for good (taskOf clears when the result goes back): the task lives under it (its
  // drawer), not as a chat of its own in the list.
  parentId: text("parent_id").references((): AnySQLiteColumn => chats.id, { onDelete: "set null" }),
  // The hand-off chain since the person's last message (runtime.ts chain): chained turns queued, rounds in a row with
  // no progress, and when it started (work closed as done after it is a repeat). Here, not in memory: a restart keeps it.
  chainSpent: integer("chain_spent").notNull().default(0),
  chainStall: integer("chain_stall").notNull().default(0),
  chainSince: integer("chain_since").notNull().default(0),
  createdAt: integer("created_at").notNull()
})

// Spec 030: the people of a shared channel and their role there. Owners join or discard its worktrees and decide a
// routine's approvals; every member writes and asks its agents for work.
export const chatPeople = sqliteTable(
  "chat_people",
  {
    chatId: text("chat_id").notNull().references(() => chats.id, { onDelete: "cascade" }),
    personId: text("person_id").notNull(),
    role: text({ enum: ["owner", "member"] }).notNull(),
    joinedAt: integer("joined_at").notNull()
  },
  (t) => [primaryKey({ columns: [t.chatId, t.personId] }), index("chat_people_by_person").on(t.personId)]
)

export const chatMembers = sqliteTable(
  "chat_members",
  {
    chatId: text("chat_id").notNull().references(() => chats.id, { onDelete: "cascade" }),
    agentId: text("agent_id").notNull().references(() => agents.id, { onDelete: "cascade" }),
    position: integer().notNull()
  },
  (t) => [primaryKey({ columns: [t.chatId, t.agentId] })]
)

// Teams (spec 010): a named, ordered group of agents, in a project or global. Organisation only: adding one to a
// chat copies its members, `@team` routes to one of them (router.ts). Its handle comes from its name, like an agent's.
export const agentTeams = sqliteTable("agent_teams", {
  id: text().primaryKey(),
  projectId: text("project_id").references(() => projects.id, { onDelete: "cascade" }),
  name: text().notNull(),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull()
})

export const agentTeamMembers = sqliteTable(
  "agent_team_members",
  {
    teamId: text("team_id").notNull().references(() => agentTeams.id, { onDelete: "cascade" }),
    agentId: text("agent_id").notNull().references(() => agents.id, { onDelete: "cascade" }),
    position: integer().notNull() // 0 = first: the team's fallback when routing fails
  },
  (t) => [primaryKey({ columns: [t.teamId, t.agentId] })]
)

export const messages = sqliteTable(
  "messages",
  {
    id: text().primaryKey(),
    chatId: text("chat_id").notNull().references(() => chats.id, { onDelete: "cascade" }),
    role: text({ enum: ["user", "assistant"] }).notNull(),
    agentId: text("agent_id"),
    text: text().notNull(),
    model: text(),
    error: text(),
    steps: text().notNull().default("[]"), // JSON of Step[]
    switches: text({ mode: "json" }).$type<ReadonlyArray<Switch>>().notNull().default([]), // failover moves before this reply
    memoryIds: text("memory_ids", { mode: "json" }).$type<ReadonlyArray<string>>().notNull().default([]), // the facts in this reply's prompt (the memory scorecard)
    turnId: text("turn_id"), // the turn that wrote this reply (its workspace changes and checkpoint)
    changes: text({ mode: "json" }).$type<ReadonlyArray<FileChange>>().notNull().default([]), // files the turn changed
    revertedAt: integer("reverted_at"), // the turn's changes were undone
    accountId: text("account_id"), // the account that answered
    cost: real(), // estimated USD (subscriptions: the API equivalent)
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    durationMs: integer("duration_ms"), // how long the turn took (the chat's turn summary)
    roundOf: text("round_of"), // spec 035: the asker's turn when this reply answered in a round of hand-offs
    outside: integer({ mode: "boolean" }).notNull().default(false), // text from outside (webhook, watch): never learned without review
    hidden: integer({ mode: "boolean" }).notNull().default(false), // a quiet routine run's prompt (turns.prompt_id): kept, not shown or read as chat
    authorPersonId: text("author_person_id"), // spec 030: the person who wrote a user message in a shared channel; null: an agent, or before people existed
    at: integer().notNull()
  },
  (t) => [index("messages_by_chat").on(t.chatId, t.at), check("messages_role", sql`${t.role} IN ('user', 'assistant')`)]
)

export const memories = sqliteTable(
  "memories",
  {
    id: text().primaryKey(),
    scope: text().notNull(),
    kind: text({ enum: ["fact", "skill"] }).notNull().default("fact"),
    title: text().notNull().default(""),
    text: text().notNull(),
    normalized: text().notNull(),
    state: text({ enum: ["pending", "active", "forgotten"] }).notNull(),
    origin: text({ enum: ["auto", "manual"] }).notNull(),
    chatId: text("chat_id"),
    agentId: text("agent_id"), // the agent that kept it (zorel_remember, or the one a chat's learning credits); null: learned from the chat
    replaces: text(), // a proposed improvement: the active skill it would replace when approved
    reason: text(), // why it was proposed (an agent's words), shown on review
    createdAt: integer("created_at").notNull(),
    confirmedAt: integer("confirmed_at").notNull(),
    // D17 seams for hosting: who owns it and who hears it. Today always the local owner.
    owner: text().notNull().default("local"),
    audience: text({ enum: ["owner", "project", "workspace"] }).notNull().default("project"),
    // Other words for the same idea (consolidation writes them): indexed for search, never shown or sent.
    keywords: text().notNull().default(""),
    // Always in the prompt (the person marks it), ahead of the most recent ones.
    essential: integer({ mode: "boolean" }).notNull().default(false),
    // Skills only: the agents that see it (ids, JSON). Empty: all of them.
    agents: text({ mode: "json" }).$type<ReadonlyArray<string>>().notNull().default([])
  },
  // ponytail: one memory per text and scope, whoever owns it; with more than one owner (hosting, D17) the key becomes
  // (scope, owner, normalized), in a migration that keeps memory_versions (rebuilding the table cascades them away).
  (t) => [unique("memories_scope_normalized").on(t.scope, t.normalized)]
)

// The memory's map (2026-11-05): the things the facts are about (entities) and how they relate, so an agent recalls
// by association. Each project has its own map; an entity's scope follows the facts that mention it (user,
// project:<id>, agent:<id>). Facts are the proof: an entity lives while a fact mentions it.
export const entities = sqliteTable(
  "entities",
  {
    id: text().primaryKey(),
    scope: text().notNull(),
    name: text().notNull(),
    normalized: text().notNull(),
    type: text({ enum: ["project", "agent", "concept", "subject"] }).notNull(),
    aliases: text({ mode: "json" }).$type<ReadonlyArray<string>>().notNull().default([]), // other names it was given ("vercel.com")
    summary: text().notNull().default(""),
    weight: integer().notNull().default(1), // how often facts mentioned it
    createdAt: integer("created_at").notNull(),
    usedAt: integer("used_at").notNull() // last mentioned or recalled
  },
  (t) => [unique("entities_scope_normalized").on(t.scope, t.normalized)]
)
// Which fact mentions which entity (its proof). Goes with the fact.
export const memoryEntities = sqliteTable(
  "memory_entities",
  {
    memoryId: text("memory_id").notNull().references(() => memories.id, { onDelete: "cascade" }),
    entityId: text("entity_id").notNull().references(() => entities.id, { onDelete: "cascade" })
  },
  (t) => [primaryKey({ columns: [t.memoryId, t.entityId] }), index("memory_entities_entity").on(t.entityId)]
)
// A named relation a fact states ("Deploy" goes to "Vercel"). invalidAt: a later correction made it untrue (kept, not deleted).
export const relations = sqliteTable(
  "relations",
  {
    id: text().primaryKey(),
    scope: text().notNull(),
    src: text().notNull().references(() => entities.id, { onDelete: "cascade" }),
    dst: text().notNull().references(() => entities.id, { onDelete: "cascade" }),
    rel: text().notNull(),
    memoryId: text("memory_id").references(() => memories.id, { onDelete: "set null" }),
    createdAt: integer("created_at").notNull(),
    invalidAt: integer("invalid_at")
  },
  (t) => [unique("relations_src_dst_rel").on(t.src, t.dst, t.rel), index("relations_dst").on(t.dst)]
)
// A link the person made between two maps ("related to"): recall crosses it, and only it.
export const entityLinks = sqliteTable(
  "entity_links",
  {
    a: text().notNull().references(() => entities.id, { onDelete: "cascade" }),
    b: text().notNull().references(() => entities.id, { onDelete: "cascade" }),
    createdAt: integer("created_at").notNull()
  },
  (t) => [primaryKey({ columns: [t.a, t.b] })]
)

export const mcpServers = sqliteTable("mcp_servers", {
  id: text().primaryKey(),
  projectId: text("project_id").references(() => projects.id, { onDelete: "cascade" }),
  ownerId: text("owner_id"), // null: the team's connector (an admin's); a person id: theirs alone, served to nobody else (connections.ts)
  name: text().notNull(),
  command: text().notNull().default(""),
  args: text().notNull().default("[]"), // JSON of string[]
  url: text().notNull().default(""),
  envKeys: text("env_keys").notNull().default("[]"), // JSON of string[]; the values live in the keychain
  mode: text({ enum: ["read", "approve", "auto"] }).notNull(),
  auth: text({ enum: ["none", "oauth"] }).notNull().default("none"), // oauth: signs in through the browser (oauth.ts)
  enabled: integer({ mode: "boolean" }).notNull().default(true),
  createdAt: integer("created_at").notNull()
})

// ---------- turn runtime (ARCHITECTURE §5) ----------

/** Long work an agent left running (spec 063): it ended its reply, and is called back once when this ends. */
export const waits = sqliteTable(
  "waits",
  {
    id: text().primaryKey(),
    chatId: text("chat_id").notNull().references(() => chats.id, { onDelete: "cascade" }),
    agentId: text("agent_id"),
    turnId: text("turn_id").notNull(), // the reply that left it: who it speaks for, its request and whether outside text started it
    command: text().notNull(),
    cwd: text().notNull(),
    why: text().notNull(), // the agent's few words for the person
    until: integer(), // it waits for this time, not for a command (command is then empty)
    limitMs: integer("limit_ms").notNull(),
    state: text({ enum: ["running", "ended", "stopped", "limit", "cut"] }).notNull(), // cut: Zorel closed under it
    exitCode: integer("exit_code"), // of one that ended by itself
    called: integer({ mode: "boolean" }).notNull().default(false), // its agent was called back, or needs no call
    startedAt: integer("started_at").notNull(),
    endedAt: integer("ended_at")
  },
  (t) => [index("waits_by_chat").on(t.chatId, t.startedAt), index("waits_open").on(t.called)]
)

export const turns = sqliteTable(
  "turns",
  {
    id: text().primaryKey(),
    chatId: text("chat_id").notNull().references(() => chats.id, { onDelete: "cascade" }),
    agentId: text("agent_id"),
    model: text().notNull(),
    accountId: text("account_id"),
    clientId: text("client_id").unique(), // `send` idempotency; chained turns have none
    artifactContext: text("artifact_context", { mode: "json" }).$type<SelectionContext>(), // the artifact open beside the chat when the message was sent (spec 044); null: none
    state: text({ enum: ["queued", "running", "completed", "failed", "interrupted"] }).notNull(),
    depth: integer().notNull().default(0), // consecutive agent replies without a message from you
    route: integer({ mode: "boolean" }).notNull().default(false), // who answers is picked (router.ts) when it starts
    routeTeamId: text("route_team_id"), // routed among this team's members (an @team call); null: the chat's members
    // Spec 035 FR-1.4: why the router picked this agent ("its remit", or "fallback: …" when it couldn't decide); null: not routed.
    routeNote: text("route_note"),
    outside: integer({ mode: "boolean" }).notNull().default(false), // started by outside text (webhook, watch) or handed off from it: runs at "ask"
    personId: text("person_id"), // whose message started it (spec 014): their personal memory and browser logins; null: the chat's owner
    // A routine run's turn: a reply that is exactly NOTHING_TO_REPORT ends it quiet (no message), and then its prompt
    // (promptId, the message that started it) is hidden from the chat.
    quiet: integer({ mode: "boolean" }).notNull().default(false),
    promptId: text("prompt_id"), // also: what a teammate sent back that this turn answers (spec 055)
    // Spec 058: nobody was at work and a goal was still open, so the server called the agent that owns it to go on.
    followUp: integer("follow_up", { mode: "boolean" }).notNull().default(false),
    waitId: text("wait_id"), // spec 063: the long work whose end this turn answers
    // Started by an automatic routine run (webhook, watch, schedule, day start, or a flow step of one; not "Run now", not a
    // person): counted against its agent's hourly cap (routines.ts overAutomaticCap).
    automatic: integer({ mode: "boolean" }).notNull().default(false),
    createdAt: integer("created_at").notNull(),
    startedAt: integer("started_at"),
    endedAt: integer("ended_at"),
    firstTokenAt: integer("first_token_at"), // latency to first text (per-turn metrics)
    error: text(), // code (ErrorCode) or the engine message
    partialText: text("partial_text").notNull().default(""), // text so far: a kill -9 doesn't lose what already arrived
    resumes: integer().notNull().default(0), // spec 047: times a crash put this turn back in the queue (capped by RESUME_MAX)
    messageId: text("message_id"),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    cachedTokens: integer("cached_tokens").notNull().default(0),
    switches: text({ mode: "json" }).$type<ReadonlyArray<Switch>>().notNull().default([]), // failover moves in this turn (per-turn metrics)
    // Workspace checkpoints (git trees in Zorel's shadow repo of the project): before and after the turn.
    cost: real(), // estimated USD at the time (ARCHITECTURE §10.2)
    treeBefore: text("tree_before"),
    treeAfter: text("tree_after"),
    // A round of hand-offs by mention (runtime.ts chain). On a teammate's turn: the asker's turn that opened the
    // round, and the task the hand-off opened. On the asker's turn: the round's state (open, covered when a teammate
    // already called the asker back, closed once every teammate answered) and whether an answer made progress.
    roundOf: text("round_of"),
    taskId: text("task_id"),
    // Spec 062: the person's message this turn works on, handed down to every turn and task that comes from it. Null: no
    // person asked (a routine), or it is from before.
    requestId: text("request_id"),
    roundState: text("round_state", { enum: ["open", "covered", "closed"] }),
    roundProgress: integer("round_progress", { mode: "boolean" }).notNull().default(false)
  },
  (t) => [index("turns_by_chat").on(t.chatId, t.state, t.createdAt), index("turns_by_round").on(t.roundOf)]
)

export const steps = sqliteTable(
  "steps",
  {
    id: text().primaryKey(),
    turnId: text("turn_id").notNull().references(() => turns.id, { onDelete: "cascade" }),
    kind: text({ enum: ["read", "edit", "run", "search", "tool", "delegate"] }).notNull(),
    title: text().notNull(),
    detail: text().notNull().default(""), // the command, path or URL behind the title; "" on steps saved before it existed
    tool: text(),
    args: text().notNull().default(""), // spec 047: the call's params as text, secrets masked and clipped; written when the step starts
    files: text().notNull().default("[]"), // JSON of string[]
    status: text({ enum: ["running", "waiting", "ok", "error", "refused"] }).notNull(),
    startedAt: integer("started_at").notNull(),
    durationMs: integer("duration_ms"),
    changes: text().notNull().default("[]"), // JSON of FileChange[]
    output: text().notNull().default(""),
    line: integer(), // the line an edit starts at, when the engine knows it; null otherwise
  },
  (t) => [index("steps_by_turn").on(t.turnId, t.startedAt)]
)

// Spec 035: each model request inside a turn, timed by the runtime from the engine's `call` events. estimated: the
// engine can't tell requests apart, so the row is the whole turn.
export const modelCalls = sqliteTable(
  "model_calls",
  {
    id: text().primaryKey(),
    turnId: text("turn_id").notNull().references(() => turns.id, { onDelete: "cascade" }),
    seq: integer().notNull(),
    model: text().notNull(),
    accountId: text("account_id"),
    startedAt: integer("started_at").notNull(),
    firstTokenAt: integer("first_token_at"),
    endedAt: integer("ended_at").notNull(),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    cachedTokens: integer("cached_tokens").notNull().default(0),
    cost: real(),
    estimated: integer({ mode: "boolean" }).notNull().default(false)
  },
  (t) => [index("model_calls_by_turn").on(t.turnId, t.seq)]
)

export const approvals = sqliteTable(
  "approvals",
  {
    id: text().primaryKey(),
    chatId: text("chat_id").notNull().references(() => chats.id, { onDelete: "cascade" }),
    // One of the two: a turn's tool call, or a routine flow's step (spec 013).
    turnId: text("turn_id").references(() => turns.id, { onDelete: "cascade" }),
    runStepId: text("run_step_id").references((): AnySQLiteColumn => routineRunSteps.id, { onDelete: "cascade" }),
    stepId: text("step_id"),
    agentId: text("agent_id"),
    kind: text({ enum: ["command", "edit", "tool", "network", "question"] }).notNull(), // question: zorel_ask_user
    tool: text().notNull(),
    summary: text().notNull(),
    args: text().notNull(), // JSON with masked secrets
    cwd: text(),
    alwaysKey: text("always_key"),
    actionHash: text("action_hash"), // spec 047: SHA-256 of tool + raw params this card approves (null: a question, or a card from before)
    proposal: text({ mode: "json" }).$type<ProposalOf>(), // a proposal to create or change agents (null: any other card)
    // Plain words (approval-words.ts): what the server knows about the call, never the agent's text. Null: an older card.
    words: text({ mode: "json" }).$type<ApprovalWords>(),
    preview: text(), // exactly what will be done or sent, secrets masked
    review: text({ mode: "json" }).$type<{ by: string; verdict: "approved" | "changes_requested" | "blocked" | null; round: number; at: number }>(), // spec 053: the asking agent's latest review in this chat when the card was drawn
    createdAt: integer("created_at").notNull(),
    expiresAt: integer("expires_at").notNull(),
    outcome: text({ enum: ["approved", "always", "denied", "expired"] }), // null: open
    reason: text(),
    decidedBy: text("decided_by", { enum: ["user", "rule", "expiry"] }),
    decidedAt: integer("decided_at"),
    decidedByPerson: text("decided_by_person") // spec 030: who decided it (the person who started the turn, or a channel owner)
  },
  (t) => [index("approvals_open").on(t.outcome, t.chatId), check("approvals_anchor", sql`(${t.turnId} IS NULL) <> (${t.runStepId} IS NULL)`)]
)

export type ApprovalWords = { readonly title: Phrase; readonly consequence?: Phrase | undefined; readonly actionLabel?: Phrase | undefined }

// Files sent with messages (ARCHITECTURE §12). Uploaded first (message_id null), linked when sent.
export const attachments = sqliteTable(
  "attachments",
  {
    id: text().primaryKey(),
    chatId: text("chat_id").notNull().references(() => chats.id, { onDelete: "cascade" }),
    messageId: text("message_id"),
    name: text().notNull(),
    mime: text().notNull(),
    size: integer().notNull(),
    path: text().notNull(), // under <dataDir>/attachments/<chat>
    createdAt: integer("created_at").notNull()
  },
  (t) => [index("attachments_by_message").on(t.messageId)]
)

// Small server-side choices the person made once (e.g. accepting the failover terms warning).
export const preferences = sqliteTable("preferences", {
  key: text().primaryKey(),
  value: text().notNull()
})

// Audit log (Settings › Audit log): who changed what, written through evlog's audit helpers (audit.ts).
// Append-only from the app: rows are inserted and read, never updated.
export const auditEvents = sqliteTable(
  "audit_events",
  {
    id: text().primaryKey(),
    at: integer().notNull(),
    action: text().notNull(), // "agent.updated"
    actorType: text("actor_type", { enum: ["user", "system", "api", "agent"] }).notNull(),
    actorId: text("actor_id").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id").notNull(),
    targetName: text("target_name").notNull(),
    outcome: text({ enum: ["success", "failure", "denied"] }).notNull(),
    reason: text(),
    changes: text({ mode: "json" }).$type<ReadonlyArray<{ field: string; before: string | null; after: string | null }>>().notNull().default([])
  },
  (t) => [index("audit_events_at").on(t.at)]
)


// Routines (phase 7): an agent's recurring or triggered work. Each has its own chat; a run is a message in it.
// cron: when it runs by itself (null: only "Run now" or the webhook). token: the secret of its local webhook
// (POST /api/hooks/:token), null when it has none. next_run_at is the next due time (null: not scheduled).
export const routines = sqliteTable("routines", {
  id: text().primaryKey(),
  agentId: text("agent_id").notNull().references(() => agents.id, { onDelete: "cascade" }),
  chatId: text("chat_id").notNull().references(() => chats.id, { onDelete: "cascade" }),
  name: text().notNull(),
  prompt: text().notNull(),
  cron: text(),
  token: text().unique(),
  watch: text({ mode: "json" }).$type<RoutineWatch>(), // a connector's read tool it polls; null: none
  watchSeen: text("watch_seen", { mode: "json" }).$type<ReadonlyArray<string>>(), // keys of the items already seen; null: not polled yet
  watchAt: integer("watch_at"), // last poll
  enabled: integer({ mode: "boolean" }).notNull().default(true),
  nextRunAt: integer("next_run_at"),
  lastRunAt: integer("last_run_at"),
  lastStatus: text("last_status", { enum: ["started", "skipped", "failed"] }),
  createdAt: integer("created_at").notNull(),
  // Spec 012: runs once per local day at the person's first activity (or their usual start + 3 h).
  onDayStart: integer("on_day_start", { mode: "boolean" }).notNull().default(false),
  dayRanOn: text("day_ran_on"), // local date (YYYY-MM-DD) of the last day-start run
  lookFirst: integer("look_first", { mode: "boolean" }).notNull().default(false), // a small model checks a watch's items first
  delivery: text({ mode: "json" }).$type<RoutineDelivery>().notNull().default({ channels: ["notify"] }),
  tell: text({ enum: ["every", "something", "brief"] }).notNull().default("something"),
  urgent: integer({ mode: "boolean" }).notNull().default(false), // a "needs you" pings even in quiet hours
  version: integer(), // spec 013: its flow's current version (routine_versions.n); null: a spec 012 routine
  schedule: text({ mode: "json" }).$type<RoutineSchedule>(), // spec 013: once or monthly; null: cron (or no clock)
  timezone: text(), // whose clock `cron` and `schedule` are read in: the zone of whoever set them; null (older routines): the zone in Settings
  watchEvery: integer("watch_every").notNull().default(5), // minutes between a watch's checks: 1, 5, 15 or 60
  // Where each run happens: its own chat ("own"), a chat the person picked ("chat", run_chat_id; its agent joins it),
  // or a new chat per run ("new"). A picked chat deleted later falls back to its own.
  runIn: text("run_in", { enum: ["own", "chat", "new"] }).notNull().default("own"),
  runChatId: text("run_chat_id").references(() => chats.id, { onDelete: "set null" })
})

// Spec 013: each saved state of a routine's flow. A run keeps the version it started on.
export const routineVersions = sqliteTable(
  "routine_versions",
  {
    routineId: text("routine_id").notNull().references(() => routines.id, { onDelete: "cascade" }),
    n: integer().notNull(),
    graph: text({ mode: "json" }).$type<FlowGraph>().notNull(),
    createdAt: integer("created_at").notNull()
  },
  (t) => [primaryKey({ columns: [t.routineId, t.n] })]
)

// One run of a routine (spec 012): queued (an outside event waiting its turn), running, done. Its outcome comes
// from the agent's last line; summary/report feed the brief and the next run's "what changed".
export const routineRuns = sqliteTable(
  "routine_runs",
  {
    id: text().primaryKey(),
    routineId: text("routine_id").notNull().references(() => routines.id, { onDelete: "cascade" }),
    trigger: text({ enum: ["schedule", "day_start", "now", "webhook", "watch"] }).notNull(),
    payload: text({ mode: "json" }).$type<unknown>(), // the event's content while queued (a webhook body, new items)
    label: text(), // what the payload is ("New from GitHub (list_runs)")
    state: text({ enum: ["queued", "running", "done"] }).notNull(),
    outcome: text({ enum: ["nothing", "something", "needs", "quiet"] }),
    summary: text().notNull().default(""),
    report: text().notNull().default(""),
    turnId: text("turn_id"),
    messageId: text("message_id"),
    triageTokens: integer("triage_tokens").notNull().default(0),
    cost: real(),
    held: integer({ mode: "boolean" }).notNull().default(false), // a ping held for the brief (quiet hours, "brief only")
    deliveredAt: integer("delivered_at"),
    deliveryNote: text("delivery_note"),
    readAt: integer("read_at"),
    createdAt: integer("created_at").notNull(),
    startedAt: integer("started_at"),
    endedAt: integer("ended_at"),
    version: integer(), // spec 013: the flow version it runs on; null: the spec 012 path
    chatId: text("chat_id") // the chat it ran in (its routine's own, a picked one, or one made for it); null: its own
  },
  (t) => [index("routine_runs_queue").on(t.routineId, t.state, t.createdAt), index("routine_runs_by_time").on(t.createdAt)]
)

// Spec 013: one step of a flow run. may_have_written is set right before a write call goes out and cleared when its
// answer comes back: still set after a restart means it may have reached the connector (state "uncertain").
export const routineRunSteps = sqliteTable(
  "routine_run_steps",
  {
    id: text().primaryKey(),
    runId: text("run_id").notNull().references(() => routineRuns.id, { onDelete: "cascade" }),
    nodeId: text("node_id").notNull(),
    attempt: integer().notNull().default(1),
    state: text({ enum: ["running", "done", "failed", "skipped", "waiting", "uncertain"] }).notNull(),
    branch: text(),
    input: text().notNull().default(""), // previews ≤ 4000, masked
    output: text().notNull().default(""),
    outputFile: text("output_file"), // the whole output when longer, under <dataDir>/runs
    mayHaveWritten: integer("may_have_written", { mode: "boolean" }).notNull().default(false),
    error: text(),
    startedAt: integer("started_at").notNull(),
    endedAt: integer("ended_at")
  },
  (t) => [index("routine_run_steps_by_run").on(t.runId, t.startedAt)]
)

// Knowledge pages (phase 3b): longer Markdown notes by scope ("user", "project:<id>",
// "agent:<id>", as memories), searched with FTS (page_index, kept by triggers), every change kept as a version.
// pinned: its title goes into every turn's context in that scope (the body is read on demand).
export const pages = sqliteTable("pages", {
  id: text().primaryKey(),
  scope: text().notNull(),
  title: text().notNull(),
  body: text().notNull(),
  pinned: integer({ mode: "boolean" }).notNull().default(false),
  // Its Markdown file, relative to the knowledge folder ("projects/zorel/Deploy.md"), and that file's hash as last
  // written or read: a file whose hash differs was edited outside Zorel. null: not written yet.
  file: text(),
  hash: text(),
  updatedAt: integer("updated_at").notNull(),
  createdAt: integer("created_at").notNull()
})
export const pageVersions = sqliteTable("page_versions", {
  id: text().primaryKey(),
  pageId: text("page_id").notNull().references(() => pages.id, { onDelete: "cascade" }),
  n: integer().notNull(),
  title: text().notNull(),
  body: text().notNull(),
  by: text().notNull(), // "you" or the agent's name
  at: integer().notNull()
})

// The people in a project on a team server (spec 014): they see its chats, files and agents. Owners and admins see
// every project; members only theirs. Unused on the desktop (one owner sees everything).
export const projectMembers = sqliteTable(
  "project_members",
  {
    projectId: text("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    personId: text("person_id").notNull(),
    addedAt: integer("added_at").notNull()
  },
  (t) => [primaryKey({ columns: [t.projectId, t.personId] }), index("project_members_person").on(t.personId)]
)

// Paired devices (spec 014 M4, the phone app of spec 016): each makes its own P-256 key at pairing and keeps it; the
// server keeps only the public half. Waiting until the person (or an admin) confirms it by name; revoked never comes back.
export const devices = sqliteTable(
  "devices",
  {
    id: text().primaryKey(),
    personId: text("person_id").notNull(),
    name: text().notNull(),
    kind: text({ enum: ["phone", "computer", "browser"] }).notNull().default("computer"), // as it said on claiming; a phone signs more; a browser (spec 037) has no key, its session is its credential
    publicKey: text("public_key").notNull(), // JWK (P-256), as the device sent it
    state: text({ enum: ["active", "revoked"] }).notNull(),
    createdAt: integer("created_at").notNull(),
    usedAt: integer("used_at"),
    model: text(), // the phone's model as it reports it ("iPhone 15 Pro"), when it sent one
    os: text(), // the phone's system ("iOS 18.2", "Android 15"), when it sent one
    pushToken: text("push_token"), // a phone's Expo push token (spec 030, D15), or a browser's web push subscription as JSON (web-push.ts)
    // The app's install on the phone, as it reports it: a re-pair from the same install replaces the older device.
    installationId: text("installation_id")
  },
  (t) => [index("devices_person").on(t.personId)]
)

// One-time pairing codes: only a hash is kept; used once, within 5 minutes.
export const pairingCodes = sqliteTable("pairing_codes", {
  hash: text().primaryKey(),
  // Whose new device it pairs; none for an invite, whose claim makes the person (with `role`).
  personId: text("person_id"),
  role: text(),
  // The name the person gave the new device when making the code; the claim uses it instead of the one the device sends.
  deviceName: text("device_name"),
  // An invite bound to an e-mail address (spec 037): the web sign-up refuses any other. None = any address.
  email: text(),
  expiresAt: integer("expires_at").notNull(),
  used: integer({ mode: "boolean" }).notNull().default(false)
})

// Tasks (spec 027): a piece of work one agent is given, with a start and an end. Stored: open or closed, and the
// outcome of the last report. The live state (needs you, working, queued…) is derived at read time, never stored.
// The project comes from the origin chat. A hand-off's row lives while its task chat does (set null when it goes).
export const tasks = sqliteTable(
  "tasks",
  {
    id: text().primaryKey(),
    chatId: text("chat_id").notNull().references(() => chats.id, { onDelete: "cascade" }), // the chat the task came from
    taskChatId: text("task_chat_id").references(() => chats.id, { onDelete: "set null" }), // the hand-off's own chat, if any
    agentId: text("agent_id").notNull().references(() => agents.id, { onDelete: "cascade" }), // the assignee
    byAgentId: text("by_agent_id").references(() => agents.id, { onDelete: "set null" }), // who handed it over (null: the person)
    title: text().notNull(),
    detail: text(), // a task made by hand and not started yet: the text its first message will carry
    closed: text({ enum: ["done", "dropped"] }), // null: open
    outcome: text({ enum: ["done", "partial", "blocked"] }), // the last report's "Status:" line
    kind: text({ enum: ["work", "review"] }).notNull().default("work"), // spec 053: a review's report ends in a verdict
    verdict: text({ enum: ["approved", "changes_requested", "blocked"] }), // a review's last "Verdict:" line (null: none read: not approved)
    round: integer().notNull().default(1), // a review's turn at it: 1, 2, 3 (MAX_REVIEW_ROUNDS)
    subjectHash: text("subject_hash"), // SHA-256 of what the review was asked about
    tree: text(), // the project's files when the review was asked (a checkpoint's tree; null: no folder)
    checks: text({ mode: "json" }).$type<ReadonlyArray<TaskCheck>>().notNull().default([]), // what counts as done (spec 058)
    requestId: text("request_id"), // the person's message it came from (spec 062), its own tasks' too; null: a routine's, or from before
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
    closedAt: integer("closed_at")
  },
  (t) => [index("tasks_by_chat").on(t.chatId, t.closed, t.createdAt), index("tasks_by_task_chat").on(t.taskChatId), index("tasks_by_request").on(t.requestId)]
)

// Spec 033: suggestions are made by detectors (deterministic rules, no AI) reading the signals log. Not a task until
// Iniciar; Ocultar hides it for good (the same item is never proposed again: unique per owner, source and key).
export const suggestions = sqliteTable(
  "suggestions",
  {
    id: text().primaryKey(),
    ownerId: text("owner_id").notNull(), // only this person sees it
    connector: text().notNull(), // the source's name as the person reads it ("Google Agenda")
    source: text().notNull(), // "google-calendar"
    kind: text().notNull(), // the detector: "meeting_soon", "meeting_ended"
    sourceKey: text("source_key").notNull(), // the signal's key + kind: never re-created
    signalId: text("signal_id"), // what it came from (signals.id)
    title: text().notNull(),
    detail: text().notNull().default(""),
    brief: text().notNull().default(""), // the message Iniciar sends the agent (English, server template)
    state: text({ enum: ["open", "started", "hidden"] }).notNull().default("open"),
    taskId: text("task_id"), // the task Iniciar made
    expiresAt: integer("expires_at"), // drops out of the list after this
    createdAt: integer("created_at").notNull()
  },
  (t) => [unique("suggestions_owner_item").on(t.ownerId, t.source, t.sourceKey), index("suggestions_by_owner").on(t.ownerId, t.state, t.createdAt)]
)

// Spec 033: the central log every source's data passes through, per person (sources normalize into it with
// recordSignal; detectors read only this). One row per person + source + kind + key; a re-read updates at/payload.
// Pruned after 30 days.
export const signals = sqliteTable(
  "signals",
  {
    id: text().primaryKey(),
    personId: text("person_id").notNull(),
    source: text().notNull(), // "google-calendar", later "mcp:<server>", "zorel"
    kind: text().notNull(), // "event.upcoming", "event.ended", later "mail.received", "task.done"
    key: text().notNull(), // stable id at the source (an event id)
    at: integer().notNull(), // when it happened or will happen
    payload: text().notNull().default("{}"), // small JSON: title, people, link, start, end
    createdAt: integer("created_at").notNull()
  },
  (t) => [unique("signals_item").on(t.personId, t.source, t.kind, t.key), index("signals_by_person").on(t.personId, t.at)]
)

// Spec 048: a person's site logins and which agents may sign in with each. The password is never here: it is in Secrets
// (vaultKey), so a copy of the database gives nothing away.
export const vaultItems = sqliteTable(
  "vault_items",
  {
    id: text().primaryKey(),
    ownerId: text("owner_id").notNull(), // only this person sees it, and only their turns use it
    name: text().notNull(),
    origin: text().notNull(), // the exact address the password may be typed at
    username: text().notNull(),
    agentIds: text("agent_ids", { mode: "json" }).$type<ReadonlyArray<string>>().notNull().default([]),
    unattended: integer({ mode: "boolean" }).notNull().default(false), // also when no person asked (routines, webhooks)
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull()
  },
  (t) => [index("vault_by_owner").on(t.ownerId)]
)

// Spec 064: the programs outside Zorel (Claude Code, any MCP client) a person let reach their artifacts. Only the token's
// hash is kept; revoking one deletes its row (the audit log keeps that it existed).
export const programs = sqliteTable(
  "programs",
  {
    id: text().primaryKey(),
    personId: text("person_id").notNull(),
    name: text().notNull(),
    tokenHash: text("token_hash").notNull(),
    write: integer({ mode: "boolean" }).notNull(),
    expiresAt: integer("expires_at"), // null: until revoked
    createdAt: integer("created_at").notNull(),
    lastUsedAt: integer("last_used_at")
  },
  (t) => [uniqueIndex("programs_by_token").on(t.tokenHash), index("programs_by_person").on(t.personId)]
)

// Spec 044/045 and 065: the artifacts, live-editing and WhatsApp tables live in ./schema/ and are part of the one schema.
export * from "./schema/artifacts"
export * from "./schema/live"
export * from "./schema/whatsapp"

// Spec 049: meetings the bot attends. The link is stored sealed (`urlSealed`) and only its hash is searchable (`keyHash`,
// one bot per meeting per server, M14); the notes document, when there is one, belongs to the meeting until it is saved.
export const meetings = sqliteTable(
  "meetings",
  {
    id: text().primaryKey(),
    personId: text("person_id").notNull(),
    agentId: text("agent_id"),
    platform: text().notNull().default("google-meet"),
    title: text().notNull().default(""),
    urlSealed: text("url_sealed").notNull(),
    keyHash: text("key_hash").notNull(),
    state: text().notNull().default("idle"),
    failure: text(),
    ending: text(),
    startedAt: integer("started_at"),
    endedAt: integer("ended_at"),
    notesMarkdown: text("notes_markdown"),
    createdAt: integer("created_at").notNull()
  },
  (t) => [index("meetings_by_person").on(t.personId, t.createdAt), index("meetings_by_key").on(t.keyHash, t.state)]
)

// The transcript: one row per piece, written before the audio chunk is released. `gap` marks audio nobody transcribed.
export const meetingSegments = sqliteTable(
  "meeting_segments",
  {
    meetingId: text("meeting_id").notNull().references(() => meetings.id, { onDelete: "cascade" }),
    seq: integer().notNull(),
    startMs: integer("start_ms").notNull(),
    endMs: integer("end_ms").notNull(),
    speaker: text(),
    text: text().notNull(),
    gap: integer({ mode: "boolean" }).notNull().default(false)
  },
  (t) => [primaryKey({ columns: [t.meetingId, t.seq] })]
)

export const meetingItems = sqliteTable(
  "meeting_items",
  {
    id: text().primaryKey(),
    meetingId: text("meeting_id").notNull().references(() => meetings.id, { onDelete: "cascade" }),
    kind: text({ enum: ["decision", "action", "question", "risk"] }).notNull(),
    text: text().notNull(),
    owner: text(),
    due: integer(),
    segments: text().notNull().default("[]"), // JSON array of seq numbers
    // What the person did with it: still open, accepted (handed to an agent to become a task, a reminder, a document...), or dismissed.
    status: text({ enum: ["open", "accepted", "dismissed"] }).notNull().default("open"),
    // Who raised it: the model reading the transcript, or the person asking Zorel aloud in the call or in the Meet chat.
    source: text({ enum: ["model", "voice", "chat"] }).notNull().default("model"),
    // What Zorel would create for it, as a first draft the agent refines when the person accepts.
    proposal: text()
  },
  (t) => [index("meeting_items_by_meeting").on(t.meetingId)]
)

// A person's Agenda rule (M9): `manual`, `ask_before` or `auto_with_others`, for all their calls or one event.
export const meetingRules = sqliteTable(
  "meeting_rules",
  {
    personId: text("person_id").notNull(),
    eventId: text("event_id").notNull().default(""), // "" = the person's default
    rule: text({ enum: ["manual", "ask_before", "auto_with_others"] }).notNull()
  },
  (t) => [primaryKey({ columns: [t.personId, t.eventId] })]
)
