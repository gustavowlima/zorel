# Feature Specification: Workspaces

**Feature Branch**: `023-workspaces`

**Created**: 2026-11-17

**Status**: Stage 1 (local workspaces) built on the desktop, 2026-11-17: registry + first-run migration, one engine per workspace (all running), switcher, New workspace with copy (bundle API), rename/recolour/remove, per-workspace engines in Settings › Processes. Stages 2 (server workspaces) and 3 (shared/kept accounts) pending.

**Input**: Owner: "A funcionalidade de workspace já existe? E separação, e devia ter opção do que copiar do workspace:
skills, conectores etc. Vamos amadurecer a ideia." Answers (2026-11-17): main use **personal vs work** (few
workspaces, occasional switch); provider accounts **chosen at creation** (shared by default, an account can be kept to
one workspace); workspaces not open **keep running** (all engines stay up); a workspace can be **local or on another
server** ("Workspace pode ser tanto local quanto em outro servidor").

## Context

Today there is no workspace in the sense of separate spaces. Close relatives: **places** (the sidebar foot: this
computer and team servers, one window that swaps places, ⌘1…9, each a separate engine with its own data), **Move to
another computer** (Settings › Storage: export/import of the whole database, arriving inert), and a project's
**workspace folder** (where its agents work: unrelated, and keeps its name in code; the user-facing name of this
feature may need another word if "workspace" collides in the UI, see Open questions).

## Decision proposed: a workspace is a place — one data folder and one engine each, here or on a server

A workspace is one engine with its own data, wherever it runs:

- **Local workspace**: a data folder (`ZOREL_HOME`) on this computer served by an engine the app starts.
- **Server workspace**: an engine on another machine (a team server, a home server, a VPS), reached over HTTPS with the
  device-signed session places already use. A server may host **several** workspaces (one data folder + engine each,
  managed by the server) and the app lists the ones the person may open.

Both kinds sit in one list (the switcher in the sidebar foot), with ⌘1…9, notifications naming the workspace, and the
same screens: the app never needs to know where a workspace runs beyond its connection. Isolation comes from separate
databases, not from a column, so memory, agents, chats, routines, usage, connectors and pages never leak across.
Rejected: one engine with a `workspace_id` on every table (lighter, but every query must be scoped and one miss leaks
data). Today's places (this computer + team servers) become this list; a team server today is a server with one
workspace.

## User Scenarios & Testing

### User Story 1 - Keep work and personal apart (P1)

The person has "Pessoal" and "Trabalho". In Trabalho, the agents, memory ("Sobre você" included), projects, chats,
connectors and routines are only Trabalho's; switching to Pessoal shows only Pessoal's. Notifications from either
say which workspace they come from and open it.

**Acceptance**: a fact taught in Trabalho never reaches an agent in Pessoal; a routine in Pessoal runs while Trabalho
is open; a notification click switches workspace and opens the chat.

### User Story 2 - Start a workspace from another (P1)

Creating a workspace: where (**Neste computador** or **Num servidor** — one already connected, or connect a new one by
address + pairing), name, colour/icon, then "Começar do zero" or "Copiar de <workspace>" with a checklist. The source
and the target can be any mix of local and server workspaces: the source exports the checked items as a bundle and the
target imports it through its API, so copying local → server, server → local and server → server work the same way:

| Item | What is copied | Default |
|---|---|---|
| Agentes | profile, instructions, model, reserves, access (full → ask) | on |
| Skills do Zorel | the skills and who uses them (remapped to the copied agents) | on |
| Conectores (MCP) | configuration only; secrets are not copied, each asks to sign in again; arrive off | on |
| Memória "Sobre você" | facts about the person only (project/agent facts stay) | on |
| Ajustes | language, accent, limits, global reserves, notifications | on |
| Rotinas | definitions, paused | off |
| Projetos e conversas | never: they are what a workspace separates | — |

The copy is a snapshot; afterwards each workspace evolves on its own (sync is out of scope for v1).

**Acceptance**: a copy with every item on yields the same agents/skills/connectors/settings, connectors off and
signed out, full-access agents at ask, no project or chat, and no link back to the source — whether source and target
are local or on servers.

### User Story 2b - A workspace on another server (P1)

The person keeps "Trabalho" on the company's server (always on, reachable from the desktop and the phone) and
"Pessoal" on this computer. Opening Trabalho is the same as opening Pessoal; when the server is unreachable its place
says so and retries, and the local workspaces keep working.

**Acceptance**: creating a workspace on a connected server makes it appear in the list and open; one server can hold
several workspaces; losing the connection never touches other workspaces.

### User Story 3 - Accounts shared or kept to one workspace (P2)

Applies to local workspaces; a server workspace uses the accounts set up on that server (credentials never leave the
machine they were made on). Among local workspaces, subscription logins and API keys are shared by default (sign in once, every workspace uses them; usage is counted per
workspace). At creation (and later in Settings › Providers) an account can be **kept to this workspace** (e.g. the
company's Claude only in Trabalho), so other workspaces neither list nor use it.

**Acceptance**: an account kept to Trabalho never appears in Pessoal's pickers, failover or usage; a shared account's
limits show the same windows in both.

### User Story 4 - Switch, rename, remove (P2)

The switcher (sidebar foot) lists workspaces above team servers with their colour; ⌘1…9 follow its order; rename and
recolour in place; removing a workspace asks, offers an export first, and deletes its data folder.

### Edge cases

- Two workspaces open the same project folder on disk: allowed (separate restore points and chats); the second gets a
  notice that another workspace also works there.
- A workspace's engine fails to start: its place shows the error with Retry; the others keep working.
- All engines always on (owner's choice): memory cost grows with the number of workspaces; Settings shows each
  engine's memory and lets one be stopped by hand.

## Requirements

- **FR-001** Each workspace has its own data folder and engine, local or on a server; nothing is shared through the
  database.
- **FR-002** Local and server workspaces are one list of places: switcher, ⌘1…9, notifications naming the workspace,
  per-workspace window state; a server may host several workspaces and list the ones the person may open.
- **FR-002b** Copy between workspaces goes through an export bundle of the checked items and the target's import API,
  so any source/target mix works; the bundle never carries secrets.
- **FR-003** Creating from another copies only the checked items, as a snapshot, with the inert rules (connectors off
  and signed out, routines paused, full access → ask).
- **FR-004** Local workspaces' provider accounts live in a shared account registry outside the workspaces (records + CLI login folders +
  keychain entries) with an optional `workspaces` allow-list; each engine reads only the accounts allowed to it.
- **FR-005** Connector secrets and anything in the keychain are never copied between workspaces.
- **FR-006** All local workspace engines run while the app runs; each is stopped with the app and listed with its
  memory. Server workspaces run on their server regardless of the app.
- **FR-007** Usage is per workspace; the Usage screen can show one workspace or all.
- **FR-008** The first launch after this feature turns today's data folder into the first workspace ("Local" by
  default name, or the name typed in onboarding), with no data change.

## Out of scope (v1)

Syncing items between workspaces after creation; moving a project or chat between workspaces; sharing memory across
workspaces; hosting accounts/billing on a server for other people (phase 8).

## Decisions (owner, 2026-11-17)

1. UI name: **Workspace** (a chat's side panel keeps its own name; where both appear, the panel is "o painel do chat").
2. Workspaces never read each other's memory, "Sobre você" included.
3. On a server, only the server's **owner** creates workspaces.
4. Machine skills (SKILL.md on this computer) are seen by every local workspace; on/off stays per workspace (assumed,
   not contradicted by the owner).
5. The first workspace's default name is **"Local"** (en and pt-BR). Onboarding asks for it on its last step ("Nome
   deste workspace", optional, placeholder "Local"); finishing (Create agent or Set up later) renames the first workspace
   to what was typed. A list from before this (only the first workspace, id "local", still "Pessoal"/"Personal") is
   renamed to "Local" once at start (zorel-model `retire_old_default`); any other list is left alone.

## Isolation on a server (proposal, 2026-11-17 — pending the owner's OK)

Today a server runs every agent as the server's OS user: "Workspace" is the OS sandbox (bubblewrap/Seatbelt; Claude's
has no network, so `git pull`/`npm install` fail), "Full access" is the whole server (other workspaces, the data folder,
the owner's SSH keys), and in the Docker image there is no sandbox and no container engine at all (only read-only
commands run without asking). Proposed:

1. **Agents run in the agent's container on a server** (spec 009's per agent+project container) for Workspace and Full
   access; on a server, "Full access" means full inside its container, never the host.
2. **One OS user per server workspace** (or a rootless container), so one workspace's agents can't read another's data.
3. **Git credentials per workspace** (the GitHub connector's token or a deploy key), handed to the container for the
   turn only; the server owner's keys are never used.
4. **Network in the container**: on, with an optional per-project domain allow-list; CPU/memory limits adjustable.
5. **Test previews**: a container port opens in the agent's browser and in the app through the server, never exposed.
6. **Install methods**: direct install (systemd) + rootless Podman on the host is the default for agents that run code;
   Docker stays, with rootless Podman inside the Zorel container when the host allows it (user namespaces, /dev/fuse,
   or the Sysbox runtime — setup detects it); otherwise Docker mode limits agents (no pull/tests without approval) and
   setup says so. Never mount the host's Docker socket (root on the host).
