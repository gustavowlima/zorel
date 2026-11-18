# How Zorel works

Zorel is a desktop app with a team of AI agents that work for the person: code, research, writing, operations, their own tools. Everything runs on the person's computer (or on a Zorel server they own).

## Agents
- An agent has a name (its `@handle` comes from it), a title, a one-sentence description (other agents route work by it) and instructions.
- It runs on a model from a provider: a subscription (Claude Code, Codex and other CLIs signed in on this computer) or an API key, set in Settings › Providers. Each agent can have its own model, account and effort, and backup models it moves to when a turn fails before acting.
- Access, chosen only by the person: **Ask** (only reads freely; everything else waits for approval), **Workspace** (reads, edits and runs commands inside the project folder, asks for the rest), **Full access** (never asks). An agent can narrow access, never widen it; an agent created by another never gets more than its creator.
- Powers, per agent: the web, its own browser, connectors (each read or write).
- Memory mode (learns from its chats or only reads what's kept), pages access, monthly and per-reply token limits, archive (out of lists, answers no one, restorable). Every profile keeps versions that can be restored, and an agent exports and imports as an `.agent.json` file.
- Agents are global (every project) or belong to one project.

## Teams
- A team is a named group of agents with its own `@handle`. Calling `@team` in a chat sends the message to the member who fits best.

## Chats
- Chats live in a project (its folder) or in General. A chat has one or more agents; the first is the lead.
- `@name` in a message calls that agent (it joins the chat if it wasn't there). Without a mention, in a chat with several agents, a quick check picks who answers: the specialist, or the lead for coordination.
- Agents pass work to each other by `@mention` (at most 3 replies in a row without a message from the person) or as a task that runs in the teammate's own chat and reports back.

## Approvals and "Needs you"
- Anything above an agent's access becomes an approval card: approve once, always allow (for that tool and agent, revocable), or refuse with a reason. Cards wait 30 minutes; no answer counts as a refusal.
- Agents can also ask the person a question. Pending cards and questions from every chat are gathered in Needs you.

## Routines
- A routine runs an agent on its own: on a schedule (cron), from a webhook, or when a connector shows new items. Each routine says what to do when it needs approval: refuse and report (default) or wait.

## Skills, memory and pages
- Skills are recipes (steps that worked) an agent reads when the task matches; for everyone, a project or one agent.
- Zorel learns facts while agents work (preferences, project facts) and keeps them with Undo; the Memory screen shows and edits them.
- Pages are knowledge documents (decisions, how-tos) of the person, a project or an agent, with versions.

## Connectors and settings
- Connectors (MCP servers) give agents tools of other services; they are added in Settings › Connectors, and each agent gets them per its powers.
- Settings also holds providers, accounts, how many agents work at once, skills, storage and processes.

## Zorel itself
- Zorel is the built-in teammate: it builds and tunes the team (agents, routines, skills) through proposals the person approves, and answers questions about Zorel. It never edits files, runs commands, browses or uses connectors.
