# 041 Agent membership

Status: approved by the owner, 2026-12-06. Replaces the agent's project scope ("Global" or one project).

## Goal

An agent belongs to the workspace and acts only where it was put: in a channel it was added to, or in a project
whose crew it is in. No agent is callable everywhere by default. A new agent starts with no place.

## Rule

- A channel (a chat outside a project): its members are `chat.agentIds`. Adding an agent to the channel (the member
  picker, or creating the channel with it) is the insertion; any teammate can be added there.
- A project: its crew is `project.agentIds` plus the members of the project's teams (`project.teamIds` and teams
  whose `projectId` is the project). A chat in the project can only hold crew members (and Zorel).
- An @mention reaches only who is in the place: in a channel its members, in a project chat the project crew (the
  mention then joins that crew member to the chat, as before). Delegation (`zorel_start_task`, `zorel_task`) and
  scheduling (`zorel_routines`) from a chat reach only the chat's members and its project's crew.
- Zorel (the built-in) stays callable everywhere; the hidden Installer is never callable.
- The server enforces it; the client only mirrors it.

## Data model

- `Agent.projectId` is removed (contract, `agents.project_id` column dropped by a drizzle migration).
- No new table: membership already lives in `chats.agent_ids` and `projects.agent_ids` / `team_ids`.
- Existing local data (dev, no migration): the column is dropped; agents that were scoped to a project lose that
  place and appear as "Nowhere yet" unless they were already in a project's `agentIds` or a chat. Global agents keep
  the channels they are in. Nothing crashes; re-add them to the project if wanted.

## Per layer

- contracts: `Agent` and `NewAgent` lose `projectId`.
- server: `validAgents` checks the project crew (route-helpers); `crewIds` helper; `visibleTo(all, ids)` takes the
  place's agent ids; project PATCH accepts any teammate; teams can hold any teammate (`holds` gone); handles are
  unique in the workspace; Telegram and bundle use every teammate; routines/schedule open their chat outside a
  project; agent refs (memories `agent:<id>`) are visible to everyone; deleting a project no longer deletes agents.
- web: agents list column "Where it works" (channels and projects count, list on hover, "Nowhere yet"), with
  "Add to…" menu (a channel or a project); project Agents tab is one list (no "own" agents); no scope on create/edit;
  onboarding adds the first agent to the first project (or opens it in a channel); `callable` takes the place's ids.
- mobile: reads no agent scope (checked).

## Out of scope

- Per-channel roles or permissions for an agent; moving team scope (`AgentTeam.projectId` stays).

## Test plan

- server: chat create/patch in a project refuses an agent outside the crew and accepts it once added; a standalone
  channel accepts any teammate; `visibleTo` limits delegation to the place; agent-teams handle clash workspace-wide.
- web: agents list shows "Where it works" counts and "Nowhere yet"; adding an agent to a channel from the list calls
  the chat PATCH with it; `callable` honours the crew.
