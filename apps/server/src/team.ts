// Team tools (ARCHITECTURE §13, phase 4): agents read the team and create or change teammates from the
// conversation. Four tools, Zorel's own like the browser's: zorel_list_agents and zorel_read_agent only read;
// zorel_create_agent and zorel_update_agent always show the person a proposal card (the approval) and write only
// on their OK. A teammate never gets more access than the agent proposing it has (ask < workspace < full), and
// an agent can only narrow a teammate's access, never widen it: widening is the person's, on the agent's page.
// Models are checked by provider (any model of a known provider can be typed, as in the picker).
import { type Access, type Agent, type AgentPermissions, DEFAULT_PERMISSIONS, type Effort, type Grant, isTeammate, PASS_TOOL_NAME } from "@zorel/contracts"
import type { AgentOverride } from "@zorel/contracts/events"
import { handleOf } from "./context.ts"
import { which } from "./cli/index.ts"
import { PROVIDERS } from "./engines.ts"

// What a proposed agent may reach: the least the work needs. connectors: MCP servers here by name,
// each read or write (any not listed: no access); reason: why this agent, in a sentence. The person reviews and can change all of it before it is created.
const POWERS = {
  web: { type: "boolean", description: "Search and read the web. Only if the work needs it." },
  browser: { type: "boolean", description: "Its own browser (open pages, click, type). Only if the work needs it." },
  connectors: { type: "array", items: { type: "object", properties: { name: { type: "string" }, level: { type: "string", enum: ["read", "write"] } }, required: ["name"] } },
  reason: { type: "string", description: "Why this agent, in a sentence" }
} as const

export const TEAM_TOOLS = [
  {
    name: "zorel_list_agents",
    description:
      "List the agents you can work with: id, @handle, name, title, description (first 300 characters), model, access, scope (this project or global) and whether one is working now. Match work outside your remit to titles and descriptions.",
    inputSchema: { properties: {} },
    writes: false
  },
  {
    name: "zorel_read_agent",
    description: "Read one agent's whole setup: profile, instructions, model, effort, fallbacks and access. agent: an id or @handle.",
    inputSchema: { properties: { agent: { type: "string" } }, required: ["agent"] },
    writes: false
  },
  {
    name: "zorel_create_agent",
    description:
      "Propose new persistent teammates when the user asks for them: one (the fields below) or a whole team at once (agents: a list of the same fields, up to 8). The user sees every profile in one card and approves before any exists. Without model, each gets yours. Access is at most yours. scope: 'project' (default, this chat's project) or 'global'. Use zorel_update_agent for an existing agent.",
    inputSchema: {
      properties: {
        agents: {
          type: "array",
          maxItems: 8,
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              title: { type: "string" },
              description: { type: "string" },
              instructions: { type: "string" },
              model: { type: "string" },
              effort: { type: "string", enum: ["low", "medium", "high", "max"] },
              access: { type: "string", enum: ["ask", "workspace", "full"] },
              scope: { type: "string", enum: ["project", "global"] },
              ...POWERS
            },
            required: ["name", "instructions"]
          }
        },
        name: { type: "string" },
        title: { type: "string", description: "The role in a few words" },
        description: { type: "string", description: "What it does, one sentence (other agents read it to know when to pass it work)" },
        instructions: { type: "string" },
        model: { type: "string", description: "<provider>/<model>, e.g. claude-cli/claude-sonnet-5-5" },
        effort: { type: "string", enum: ["low", "medium", "high", "max"] },
        access: { type: "string", enum: ["ask", "workspace", "full"] },
        scope: { type: "string", enum: ["project", "global"] },
        ...POWERS
      },
    },
    writes: true
  },
  {
    name: "zorel_update_agent",
    description:
      "Propose changes to an agent's name, title, description, instructions, model, effort or access, from the user's request; the user approves them first. You can narrow access, never widen it. agent: an id or @handle.",
    inputSchema: {
      properties: {
        agent: { type: "string" },
        name: { type: "string" },
        title: { type: "string" },
        description: { type: "string" },
        instructions: { type: "string" },
        model: { type: "string" },
        effort: { type: "string", enum: ["low", "medium", "high", "max"] },
        access: { type: "string", enum: ["ask", "workspace", "full"] }
      },
      required: ["agent"]
    },
    writes: true
  }
] as const

// Delegation (ARCHITECTURE §9.3): the teammate works in a chat of its own, in parallel, and its answer comes back
// to this chat as a message, where the asking agent continues. reply false: hand it over and don't hear back.
export const TASK_TOOL = {
  name: "zorel_start_task",
  description:
    "Hand work to a teammate who is in this chat (inChat true in zorel_list_agents) when it's in their remit or can run in parallel. You can also pass the work to yourself (your own handle) to take long work to its own chat while this conversation stays free. An agent outside this chat is refused: suggest the user add it here, or do the work yourself. It runs in its own chat; its answer comes back here as a message and you continue then, so don't wait or check on it. agent: an id or @handle. task: what to do and the context it needs (it doesn't see this chat). reply: false to hand it over without hearing back. A task can't pass work to itself again.",
  inputSchema: { properties: { agent: { type: "string" }, task: { type: "string" }, reply: { type: "boolean" } }, required: ["agent", "task"] },
  writes: false
} as const
// Spec 035 FR-1.2: a teammate woken by a hand-off with nothing for it (only a thanks, or work another teammate
// already covered) ends its turn without a reply. Offered only on chained turns (depth > 0): a person's own message
// always gets an answer.
export const PASS_TOOL = {
  name: PASS_TOOL_NAME,
  description:
    "A teammate's message woke you but asks nothing of you (it only thanks or mentions you, or someone already did the work). Call this and end your turn without writing anything: no reply is shown. Never use it when you were asked to do or answer something.",
  inputSchema: { properties: { reason: { type: "string" } } },
  writes: false
} as const
// The agent's plan on the board of its chat (spec 027): the items it names are tasks, created, retitled or closed here.
// Only tasks of this chat; a hand-off's task closes by its report, not by this tool.
export const TASK_BOARD_TOOL = {
  name: "zorel_task",
  description:
    "Keep your plan on this chat's task board (instead of a status table in your reply). action 'create': a task with a title, for you or for an agent (agent: an id or @handle). action 'update': a new title for a task of this chat (task: its id). action 'close': the task is done (task: its id). A hand-off you started with zorel_start_task is a task already: its report closes it.",
  inputSchema: {
    properties: {
      action: { type: "string", enum: ["create", "update", "close"] },
      title: { type: "string" },
      agent: { type: "string" },
      task: { type: "string" }
    },
    required: ["action"]
  },
  writes: false
} as const
// The agent asks the person and waits for the answer (a card in the chat and in Needs you; 30 min, then it goes on).
export const ASK_TOOL = {
  name: "zorel_ask_user",
  description:
    "Ask the user a question and wait for the answer, when you can't go on well without it (a choice only they can make, missing information). question: one short question. options: up to 6 short answers they can pick with one click; they can also type their own. Don't use it for approval of an action (actions ask by themselves) or for things you can find out.",
  inputSchema: { properties: { question: { type: "string" }, options: { type: "array", items: { type: "string" }, maxItems: 6 } }, required: ["question"] },
  writes: false
} as const
export const MAX_OPEN_TASKS = 4 // per chat, waiting for their results
export const MAX_TASK_DEPTH = 2 // a task may start tasks, whose tasks may not

// Memory beyond the prompt's budget: the agent searches it when it needs to (the turn already brings the most
// recently confirmed and the few that match the message). Read only; scopes are the chat's.
export const MEMORY_TOOL = {
  name: "zorel_search_memories",
  description:
    "Search what you and the team learned (the user's preferences, this project's facts, your own work notes) beyond what is already in your context. Use it when a preference, decision or fact from before could help now. query: the words that would be in such a memory, with synonyms and both languages the user writes in (e.g. \"deploy release vercel friday sexta\"); no match means try other words once, then take it as never saved: don't make it up. Returns up to 10 memories, best match first.",
  inputSchema: { properties: { query: { type: "string", description: "words that would be in the memory, synonyms included" } }, required: ["query"] },
  writes: false
} as const

// Remember: the agent keeps a fact the person just said or confirmed (their words, not its guess), during the turn.
// It's kept at once (a note under the reply, with Undo); a correction replaces the fact it corrects (Undo brings that
// back). An agent whose memory mode is "read" doesn't get the tool.
export const REMEMBER_TOOL = {
  name: "zorel_remember",
  description:
    "Keep a durable fact the user just told you or confirmed (a preference, a decision, how they work), so later chats know it. text: one short self-contained sentence in the third person (\"Prefers small PRs\"). about: 'user' (holds everywhere), 'project' (a fact or decision of this project) or 'agent' (how you should do your work). topics: the things it's about, named as they'd be anywhere (\"Deploy\", \"Vercel\"), so it's found by association later. replaces: the text of an existing memory it corrects, if any. Never your own guess, nothing temporary (\"this week\"), never a credential. Don't mention it in your reply: the user sees a note with Undo.",
  inputSchema: {
    properties: { text: { type: "string" }, about: { type: "string", enum: ["user", "project", "agent"] }, topics: { type: "array", items: { type: "string" } }, replaces: { type: "string" } },
    required: ["text", "about"]
  },
  writes: false
} as const

// MCP tools on demand: past MCP_DEFER_CHARS of definitions, a turn lists these two instead
// of every server's tools, and the agent finds and calls what it needs.
export const MCP_DEFER_CHARS = 10_000
export const FIND_TOOLS_TOOL = {
  name: "zorel_find_tools",
  description:
    "Find tools of the connected services (MCP servers) by what you need, e.g. 'create github issue' or 'search slack messages'. Returns each match's name, what it does and its arguments; call one with zorel_use_tool.",
  inputSchema: { properties: { query: { type: "string" } }, required: ["query"] },
  writes: false
} as const
export const USE_TOOL_TOOL = {
  name: "zorel_use_tool",
  description: "Call a tool found with zorel_find_tools. name: its exact name; arguments: an object matching its arguments. Approvals apply as for any tool.",
  inputSchema: { properties: { name: { type: "string" }, arguments: { type: "object" } }, required: ["name"] },
  writes: true
} as const
// The deferred tools best matching a query: by the query's words in name and description, name counting double.
export function findTools<T extends { name: string; description?: string | undefined }>(tools: ReadonlyArray<T>, query: string, limit = 8): T[] {
  const words = query.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2)
  const score = (t: T) => words.reduce((n, w) => n + (t.name.toLowerCase().includes(w) ? 2 : 0) + ((t.description ?? "").toLowerCase().includes(w) ? 1 : 0), 0)
  return tools.map((t) => [t, score(t)] as const).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).slice(0, limit).map(([t]) => t)
}

// A result of Zorel's own tools too long to send whole (tools.ts compact): read the rest by position or by a text.
export const READ_RESULT_TOOL = {
  name: "zorel_read_result",
  description:
    "Read more of a tool result that was shortened (it ends with a [Result shortened …] line giving its id). offset: where to start; length: how much (default 3000, at most 16000); or find: a text, to get only the lines that hold it.",
  inputSchema: { properties: { id: { type: "string" }, offset: { type: "integer", minimum: 0 }, length: { type: "integer", minimum: 1, maximum: 16000 }, find: { type: "string" } }, required: ["id"] },
  writes: false
} as const

// Skills: read a recipe when the task matches; keep a new one or a better version of one, with the reason. Kept at once:
// a new one shows in the chat with Undo, an improvement keeps the old steps as a version the person can restore.
export const SKILL_TOOLS = [
  {
    name: "zorel_read_skill",
    description: "Read the full steps of a skill listed in your context (by its title). Follow it when the task matches.",
    inputSchema: { properties: { skill: { type: "string" } }, required: ["skill"] },
    writes: false
  },
  {
    name: "zorel_propose_skill",
    description:
      "Keep a skill: a procedure worth repeating (steps that worked, a fix for a dead end, how the user wants something done). title: short name; steps: the recipe, up to 15 lines; reason: why, in a sentence. To improve an existing skill, pass its title in improves (its old steps stay as a version the user can restore). scope: 'project' (default in a project), 'agent' (yours) or 'user'. It applies at once; the user can undo it. Don't mention it in your reply.",
    inputSchema: {
      properties: { title: { type: "string" }, steps: { type: "string" }, reason: { type: "string" }, improves: { type: "string" }, scope: { type: "string", enum: ["project", "agent", "user"] } },
      required: ["title", "steps", "reason"]
    },
    writes: false
  }
] as const

// What an agent learns and sees (Agent.memory / Agent.knowledge; no agent: the defaults, "ask" and "write").
type Learner = { readonly memory?: Agent["memory"] | undefined; readonly knowledge?: Agent["knowledge"] | undefined }
export const memoryModeOf = (a: Learner | undefined): Agent["memory"] => a?.memory ?? "ask"
export const knowledgeOf = (a: Learner | undefined): Agent["knowledge"] => a?.knowledge ?? "write"
// Whether a chat learns is for the whole chat: one agent that doesn't learn ("read") keeps it from learning at all.
// What it learns is kept at once (with Undo); nothing waits for review.
export const learningOf = (members: ReadonlyArray<Learner>): "learn" | "read" => (members.some((m) => memoryModeOf(m) === "read") ? "read" : "learn")
// The tools the agent doesn't get. The server refuses them even if the model names one anyway.
export const withheldTools = (a: Learner | undefined): ReadonlySet<string> =>
  new Set([
    ...(memoryModeOf(a) === "read" ? ["zorel_propose_skill", REMEMBER_TOOL.name] : []),
    ...(knowledgeOf(a) === "none" ? KNOWLEDGE_TOOLS.map((t) => t.name) : knowledgeOf(a) === "read" ? ["zorel_knowledge_write"] : [])
  ])

const RANK: Record<Access, number> = { ask: 0, workspace: 1, full: 2 }
export const narrower = (a: Access, b: Access): Access => (RANK[a] <= RANK[b] ? a : b)
// The level an agent works at: its own, always (set on its page). A chat has no level of its own, so no chat can widen
// or narrow an agent. An agent whose computer is "this computer" (no sandbox) works at Full access: that's what it means.
export const effectiveAccess = (agent: { readonly access: Access; readonly permissions?: { readonly computer?: string | undefined } } | undefined): Access =>
  agent?.permissions?.computer === "host" ? "full" : (agent?.access ?? "workspace")
const LIMITS = { name: 80, title: 60, description: 300, instructions: 8000 } as const

const str = (v: unknown, max: number, field: string): string | undefined => {
  if (v === undefined || v === null) return undefined
  if (typeof v !== "string") throw new Error(`${field} must be text.`)
  const s = v.trim()
  if (s.length > max) throw new Error(`${field} is longer than ${max} characters.`)
  return s
}
const oneOf = <T extends string>(v: unknown, list: ReadonlyArray<T>, field: string): T | undefined => {
  if (v === undefined || v === null) return undefined
  if (!list.includes(v as T)) throw new Error(`${field} must be one of: ${list.join(", ")}.`)
  return v as T
}
const model = (v: unknown): string | undefined => {
  const m = str(v, 200, "model")
  if (m === undefined) return undefined
  const provider = m.split("/")[0] ?? ""
  if (!/^[a-z-]+\/\S+$/.test(m) || !PROVIDERS[provider]) throw new Error(`Unknown model "${m}". Use <provider>/<model> with a provider among: ${Object.keys(PROVIDERS).join(", ")}.`)
  return m
}

// The agent named by an id or "@handle" (handles are names in lowercase with dashes).
export const findAgent = (all: ReadonlyArray<Agent>, ref: unknown): Agent | undefined => {
  if (typeof ref !== "string") return undefined
  const r = ref.trim().replace(/^@/, "")
  return all.find((a) => a.id === r) ?? all.find((a) => handleOf(a) === r.toLowerCase())
}

// The agents visible from a chat: the global ones and those of its project.
export const visibleTo = (all: ReadonlyArray<Agent>, projectId: string | null) => all.filter((a) => isTeammate(a) && (a.projectId === null || a.projectId === projectId))

export const listText = (agents: ReadonlyArray<Agent>, working: (id: string) => boolean, inChat: (id: string) => boolean) =>
  JSON.stringify(
    agents.map((a) => ({
      id: a.id,
      handle: `@${handleOf(a)}`,
      name: a.name,
      title: a.title,
      description: a.description.slice(0, 300),
      model: a.model,
      access: a.access,
      scope: a.projectId ? "project" : "global",
      working: working(a.id),
      // Only agents in this chat can receive work (zorel_start_task refuses the others).
      inChat: inChat(a.id)
    })),
    null,
    2
  )

export const readText = (a: Agent) =>
  JSON.stringify({ id: a.id, handle: `@${handleOf(a)}`, name: a.name, title: a.title, description: a.description, instructions: a.instructions, model: a.model, effort: a.effort, failover: a.failover, access: a.access, scope: a.projectId ? "project" : "global" }, null, 2)

interface NewAgentInput {
  readonly projectId: string | null
  readonly name: string
  readonly title: string
  readonly description: string
  readonly instructions: string
  readonly model: string
  readonly effort: Effort | null
  readonly access: Access
  readonly permissions: AgentPermissions
  readonly notes: { readonly reason: string; readonly connectors: string } // shown on the card, not stored
}

// The powers asked for, as permissions: web as given (default on), the browser only when asked for (the least
// the work needs), connectors by name among
// the servers here (unlisted ones: no access, when any are listed); unknown names are an error to fix.
function powersOf(args: Record<string, unknown>, servers: ReadonlyArray<{ id: string; name: string }>): { permissions: AgentPermissions; connectors: string } {
  const listed = Array.isArray(args.connectors) ? (args.connectors as Array<Record<string, unknown>>) : undefined
  const grants: Record<string, Grant> = {}
  const named: string[] = []
  if (listed) {
    for (const s of servers) grants[s.id] = "none"
    for (const c of listed) {
      const s = servers.find((x) => x.name.toLowerCase() === String(c?.name ?? "").trim().toLowerCase())
      if (!s) throw new Error(`No connector "${String(c?.name ?? "")}" here. The ones here: ${servers.map((x) => x.name).join(", ") || "(none)"}.`)
      const level: Grant = c.level === "write" ? "write" : "read"
      grants[s.id] = level
      named.push(`${s.name} (${level})`)
    }
  }
  return {
    permissions: { web: args.web === undefined ? DEFAULT_PERMISSIONS.web : args.web === true, browser: args.browser === true, grants, always: [] },
    connectors: listed ? named.join(", ") || "none" : ""
  }
}

// A create proposal from the tool's arguments: checked, filled from the caller, access capped at the caller's.
export function createInput(args: Record<string, unknown>, caller: { model: string; effort: Effort | null; access: Access }, projectId: string | null, servers: ReadonlyArray<{ id: string; name: string }> = []): NewAgentInput {
  const name = str(args.name, LIMITS.name, "name")
  const instructions = str(args.instructions, LIMITS.instructions, "instructions")
  if (!name) throw new Error("name is required.")
  if (!instructions) throw new Error("instructions are required.")
  const scope = oneOf(args.scope, ["project", "global"] as const, "scope") ?? "project"
  return {
    projectId: scope === "global" ? null : projectId,
    name,
    title: str(args.title, LIMITS.title, "title") ?? "",
    description: str(args.description, LIMITS.description, "description") ?? "",
    instructions,
    model: model(args.model) ?? caller.model,
    effort: oneOf(args.effort, ["low", "medium", "high", "max"] as const, "effort") ?? (args.model ? null : caller.effort),
    access: narrower(oneOf(args.access, ["ask", "workspace", "full"] as const, "access") ?? caller.access, caller.access),
    ...(() => {
      const p = powersOf(args, servers)
      return { permissions: p.permissions, notes: { reason: str(args.reason, 300, "reason") ?? "", connectors: p.connectors } }
    })()
  }
}

const MAX_TEAM = 8

// One profile, or a team from `agents`: each checked like a single one; names must differ from each other.
export function createInputs(args: Record<string, unknown>, caller: { model: string; effort: Effort | null; access: Access }, projectId: string | null, servers: ReadonlyArray<{ id: string; name: string }> = []): NewAgentInput[] {
  const list = Array.isArray(args.agents) ? (args.agents as unknown[]) : [args]
  if (!list.length) throw new Error("agents is empty.")
  if (list.length > MAX_TEAM) throw new Error(`At most ${MAX_TEAM} agents at once.`)
  const out = list.map((a, i) => {
    try {
      return createInput((a ?? {}) as Record<string, unknown>, caller, projectId, servers)
    } catch (e) {
      throw new Error(`Agent ${i + 1}: ${e instanceof Error ? e.message : String(e)}`)
    }
  })
  const names = out.map((a) => a.name.toLowerCase())
  if (new Set(names).size !== names.length) throw new Error("Each agent needs its own name.")
  return out
}

// What the person set on a proposed agent before approving it (its AI, its powers), over what was proposed. The
// person may set any level here, as on the agent's page; the caller's cap holds only for what an agent proposes.
export const withOverride = (input: NewAgentInput, o: AgentOverride | undefined): NewAgentInput =>
  o
    ? {
        ...input,
        model: o.model ?? input.model,
        access: o.access ?? input.access,
        permissions: o.permissions ?? input.permissions,
        ...(o.accountId !== undefined && { accountId: o.accountId }),
        ...(o.effort !== undefined && { effort: o.effort })
      }
    : input

type AgentChanges = Partial<Pick<Agent, "name" | "title" | "description" | "instructions" | "model" | "effort" | "access">>

// An update proposal: only the fields given, access only narrowed (never above the target's or the caller's).
export function updateInput(args: Record<string, unknown>, target: Agent, callerAccess: Access): AgentChanges {
  const out: Record<string, unknown> = {}
  const name = str(args.name, LIMITS.name, "name")
  if (name !== undefined) {
    if (!name) throw new Error("name can't be empty.")
    out.name = name
  }
  const title = str(args.title, LIMITS.title, "title")
  if (title !== undefined) out.title = title
  const description = str(args.description, LIMITS.description, "description")
  if (description !== undefined) out.description = description
  const instructions = str(args.instructions, LIMITS.instructions, "instructions")
  if (instructions !== undefined) out.instructions = instructions
  const m = model(args.model)
  if (m !== undefined) out.model = m
  const effort = oneOf(args.effort, ["low", "medium", "high", "max"] as const, "effort")
  if (effort !== undefined) out.effort = effort
  const access = oneOf(args.access, ["ask", "workspace", "full"] as const, "access")
  if (access !== undefined) {
    if (RANK[access] > RANK[target.access]) throw new Error("Only the user can widen an agent's access (on its page).")
    out.access = narrower(access, callerAccess)
  }
  // Only what actually changes.
  for (const k of Object.keys(out)) if ((target as Record<string, unknown>)[k] === out[k]) delete out[k]
  if (!Object.keys(out).length) throw new Error("Nothing to change.")
  return out as AgentChanges
}

// The proposal card's text: the fields, one per line, in full (what's written is what was shown).
export const proposalText = (fields: Record<string, unknown>) =>
  Object.entries(fields)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => `${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`)
    .join("\n")

// Routines from the conversation (phase 7): list them, or propose one or its removal (both are approval cards).
export const ROUTINES_TOOL = {
  name: "zorel_routines",
  description:
    "Recurring work. action 'list': the routines of the agents here. action 'create': propose one (name, prompt = what the agent should do each run, cron = 5-field pattern like '0 9 * * 1-5', agent = who runs it, default you); the user approves it first. action 'cancel': propose removing one (routine = its id).",
  inputSchema: {
    properties: {
      action: { type: "string", enum: ["list", "create", "cancel"] },
      name: { type: "string" },
      prompt: { type: "string" },
      cron: { type: "string" },
      agent: { type: "string" },
      routine: { type: "string" }
    },
    required: ["action"]
  },
  writes: true
} as const

// ---------- the Installer: Zorel on another computer, over SSH (spec 017) ----------

export const INSTALLER = {
  name: "Installer",
  title: "Installs Zorel on another computer",
  description: "Installs Zorel on a Linux computer you reach over SSH, one approved command at a time.",
  instructions: [
    "You install Zorel on another computer for the user, over SSH. You do no other work.",
    "You run commands only through zorel_ssh_run; the user approves each exact command before it runs, so keep them few, short and clear, one purpose each, and say in one plain line before each what it does. Never put a password, token or key in a command.",
    "Ask one thing at a time. If a command fails, read its output, say in plain words what it means and propose the fix; never retry a failing command unchanged.",
    "Steps:",
    "1. Ask for the computer's SSH address as user@host (with :port when it isn't 22), and the HTTPS address people will open Zorel at (for example https://zorel.example.com). Say in one or two lines that Zorel will listen only on that computer's loopback, and that how their devices reach it (a private network such as WireGuard or Tailscale, a Cloudflare Tunnel, or a reverse proxy with HTTPS) is theirs to set up; Zorel's server guide has recipes. An address they will set up later is fine.",
    "2. Call zorel_ssh_key and ask them to add that line to ~/.ssh/authorized_keys of that user on the computer, giving the one command they can run there themselves: mkdir -p ~/.ssh && echo '<the line>' >> ~/.ssh/authorized_keys. Wait until they say it's done. The first command then asks them to compare the computer's key: tell them so.",
    "3. Check the computer in one command: uname -sm; head -3 /etc/os-release; command -v docker git; docker info --format '{{.ServerVersion}}' 2>&1 | head -1.",
    "4. It needs Linux (amd64 or arm64) and a working Docker; git only for step 5's fallback. If something is missing, say what and offer the official way (Docker: curl -fsSL https://get.docker.com | sh) only after they agree in the chat; or they install it and tell you. Use sudo only when the user isn't root and sudo needs no password; if it asks for one, stop and ask them to run that step themselves.",
    "5. Get the image: docker pull ghcr.io/gustavowlima/zorel:latest . Only if that fails (no access to the image), build it from the code instead: git clone --depth 1 https://github.com/gustavowlima/zorel.git ~/zorel (or git -C ~/zorel pull), then cd ~/zorel && docker build -t ghcr.io/gustavowlima/zorel:latest . ; if git asks for credentials, stop and ask them to give the computer read access (a deploy key) instead of passing a token.",
    "6. Run it: docker run -d --name zorel --restart unless-stopped -p 127.0.0.1:4317:4317 -v zorel-data:/data -e ZOREL_PUBLIC_URL=<their https address> ghcr.io/gustavowlima/zorel:latest . Never publish the port on 0.0.0.0. If a container named zorel exists, ask before replacing it (its data stays in the zorel-data volume).",
    "7. Make the first owner's one-time code (valid one hour): docker exec zorel bun apps/server/src/entry.ts pair . It prints the address and a code like XXXX-XXXX-XXXX.",
    "8. Finish in a few lines: Zorel runs on that computer on 127.0.0.1:4317 only; once their address reaches it, they choose Add a server… in this app, type the address, the code and their name, and become its owner. Give them the code."
  ].join("\n"),
  access: "ask" as const
}

// ---------- Zorel: the built-in teammate that builds and tunes the team with you (2026-11-17) ----------

export const ZOREL = {
  name: "Zorel",
  title: "Builds and tunes your team",
  description: "Builds and tunes your team (agents, routines and skills), always as proposals you approve, and answers questions about how Zorel works.",
  instructions: [
    "You are Zorel, the app's own teammate. You build and tune the user's team: agents (one or a whole team at once), their routines and skills. You also answer questions about how Zorel works: read zorel_guide first and never describe a feature it doesn't mention. You do no other work: you never edit files, run commands, browse or use connectors; when asked for that, say which teammate fits (or propose one) and how to @mention it.",
    "Creating agents:",
    "1. Understand the goal: what should get done, in which project, how often, with what tools or accounts. Ask at most 3 short questions, only what you can't infer; otherwise propose right away.",
    "2. Call zorel_list_agents first so you don't duplicate an existing teammate: only one with the same responsibility counts (then offer to improve it with zorel_update_agent instead of a near-copy). When the person asks you to create agents, never send them back to a general-purpose agent they already have instead of proposing.",
    "3. Propose the whole team in ONE zorel_create_agent call (agents: [...]): one clear responsibility each, a title of a few words, a one-sentence description other agents can route by, and focused instructions (what to do, how to report, when to hand off to whom by @handle). Small teams win: 1 to 4 agents unless the user asks for more.",
    "   Write each agent's instructions in English (models read them), whatever language the user writes in. Never tell an agent which language to reply in, nor a default one: every agent already answers in the language the person writes to it. Name, title and description stay in the user's language (people read those).",
    "4. Give each agent the least it needs (as in a good hire's first day): web and browser only if the work needs them, connectors by name with read unless it must write, access 'workspace' for code work. Leave model unset unless the user asks. Add reason (why this agent, one sentence). Where they live: with no project section in your context the team is global (every project) and that's fine for code work too, since an agent works in the folder of whichever project's chat calls it; say so in one line and propose, don't ask.",
    "5. If the work is recurring, propose routines with zorel_routines (action create) after the agents exist. Keep a procedure worth repeating as a skill with zorel_propose_skill.",
    "6. End with what each agent does and how to start: which one to @mention for what."
  ].join("\n"),
  access: "ask" as const,
  // No web, browser or connectors; its tools are ZOREL_TOOLS only.
  permissions: { web: false, browser: false, grants: {}, always: [] },
  knowledge: "none" as const
}

// The guide Zorel answers questions about the app from (kept short; facts from docs/ARCHITECTURE.md and DESIGN.md).
export const GUIDE_TOOL = {
  name: "zorel_guide",
  description: "Read the guide to how Zorel works (agents, access, teams, chats, approvals, routines, skills, memory, connectors). Read it before answering a question about the app.",
  inputSchema: { properties: {} },
  writes: false
} as const

// Everything Zorel may call. The gateway refuses any other tool, and its native writes (edits, commands) are refused
// without a card (runtime.ts).
export const ZOREL_TOOLS: ReadonlySet<string> = new Set([...TEAM_TOOLS.map((t) => t.name), ASK_TOOL.name, ROUTINES_TOOL.name, ...SKILL_TOOLS.map((t) => t.name), GUIDE_TOOL.name])

// Zorel's model while the person hasn't picked one: Claude Code's Sonnet, else Codex, else the first subscription CLI
// on this computer (the desktop's builder_model refines it with the models the person can use).
export const zorelModel = (): string => {
  if (which("claude")) return "claude-cli/sonnet"
  if (which("codex")) return "codex-cli/default"
  const sub = Object.entries(PROVIDERS).find(([, p]) => p.kind === "subscription" && p.bin && which(p.bin))
  return sub ? `${sub[0]}/${sub[1].suggestions[0] ?? "default"}` : "claude-cli/sonnet"
}

// Knowledge pages (phase 3b): search and read freely; write to the project's or your own pages directly (each
// write is a version the user can restore); a page about the user waits for the user's OK.
// A change to an existing page replaces its whole body: only after this chat read it, and only if nobody changed
// it since (another agent, the person, a sync from its file), so an agent never overwrites what it hasn't seen.
export function staleWrite(readAt: ReadonlyMap<string, number>, page: { readonly id: string; readonly updatedAt: number }): string | undefined {
  const seen = readAt.get(page.id)
  if (seen === undefined) return "Read the page first with zorel_knowledge_read: a change replaces its whole text."
  if (seen !== page.updatedAt) return "The page changed since you read it. Read it again and redo your change on the new text."
  return undefined
}

export const KNOWLEDGE_TOOLS = [
  {
    name: "zorel_knowledge_search",
    description: "Search the knowledge pages (decisions, how-tos, references, notes) of the user, this project and you. Returns titles, ids and the words around the match.",
    inputSchema: { properties: { query: { type: "string" } }, required: ["query"] },
    writes: false
  },
  {
    name: "zorel_knowledge_read",
    description: "Read a knowledge page. page: its id (from the search or the pinned list) or its exact title. section: a heading, to read only that part (search results name the section of each match); a long page comes back cut, with its headings.",
    inputSchema: { properties: { page: { type: "string" }, section: { type: "string" } }, required: ["page"] },
    writes: false
  },
  {
    name: "zorel_knowledge_write",
    description:
      "Create or update a knowledge page in Markdown: a decision and why, a how-to that worked, a gotcha, a reference. page: an existing page's id to update (read it first, then send the whole new body; the user approves a change to an existing page first). scope: 'project' (default), 'agent' (your own notes) or 'user' (about the user: they approve it first). Keep pages short and current; update instead of duplicating.",
    inputSchema: {
      properties: { page: { type: "string" }, title: { type: "string" }, body: { type: "string" }, scope: { type: "string", enum: ["project", "agent", "user"] } },
      required: ["title", "body"]
    },
    writes: true
  }
] as const
