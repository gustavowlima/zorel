# 038 Module architecture

Status: draft, 2026-12-05. Awaiting owner approval. Nothing is built yet.

Zorel becomes a small core plus modules. A feature that other features do not depend on, and that holds no guarantee
(permission, consent, privacy), is a module. The core never names a module: it knows the contract only. Meeting transcription
(spec 039, to write) is the first new feature built this way; it is the test of the contract, not its reason.

## Goals

- A new feature lands as a module without editing the core.
- A module sees only what it declared and the person approved.
- A broken module never takes the rest down.
- The existing behaviour does not change while features move into modules (the current tests are the safety net).

## Non-goals (now)

- Third-party modules, a marketplace, loading code at run time. Revisit only after two first-party modules ship on the contract
  and someone outside asks (D12).
- A message queue or a separate process per module. In-process Effect services are enough at today's volume (D7).
- Moving the core's own concepts (people, chats, agents, projects, memory, tasks) into modules.

## Decisions

- **D1 Core and modules.** Core: identity, people and permissions; chats, agents, projects; model engines (`engines/`); memory and
  its rules; tasks; audit; secrets; the event bus and the scheduler; the module registry and the contracts. Modules, in the order they
  move (D13): suggestions (detectors and runner), Telegram channel, agenda, meeting (new), remote browser, phone link, connector
  catalog. Test for "core": another module depends on it, or it enforces a guarantee.
- **D2 The manifest.** A module is a value of `ZorelModule` (packages/contracts):
  `id` (kebab-case, unique), `version`, `contract` (the core contract version it was written for), `requires` (ports, D4),
  `permissions` (what the person approves, D9), `scope` (`person` | `project` | `workspace`), optional `settings` (an Effect Schema;
  the settings section is generated from it, D6), `migrations` (D8), `events` (`emits`, `listens`), `tools` (MCP tool definitions
  for agents, D7), `ui` (contributions, D6), and `start(ctx) => Effect<Stop>`. The manifest is data: the registry can list, check and
  show a module without starting it.
- **D3 Contract versions are frozen.** `contract: 1` never changes shape. A breaking change is `contract: 2`, and the core keeps 1
  working until every first-party module moved. The registry refuses a module whose contract it does not serve, with a reason shown
  in Settings, instead of failing at run time. Wire names follow the same rule (`module-state-v1`).
- **D4 Ports.** The core gives a module only the ports listed in `requires`, through `ModuleContext`. Each port is a small typed
  interface in packages/contracts and an Effect service in the server:
  `events` (publish, subscribe; D7), `scheduler` (periodic and at-a-time jobs), `storage` (the module's own tables and files, D8),
  `artifacts` (things a person sees: a transcript, a report, a file; owner, project, retention), `secrets` (use a key or an OAuth
  grant without reading the raw value where possible), `memory` (propose facts; the current rules apply, a forgotten fact stays
  refused), `tasks`, `chats`, `agents` (read and create inside the enabling person's permissions), `consent` (D10), `http` and
  `browser` (outbound access, with limits and audit), `audit`. A port exists only when a module needs it: no speculative ports. A port
  that only forwards to another is deleted.
- **D5 Lifecycle.** `discovered → enabled (permissions approved) → started → paused | failed → disabled`. The registry keeps the state
  per scope in the core's database. `start` returns a `Stop`; disabling calls it, removes the module's subscriptions, tools and UI at
  once, and keeps its data until the person deletes it. A failure is caught at the module's boundary: logged, shown on the module's
  settings section, retried with backoff (1 s doubling to 5 min), never rethrown into the core.
- **D6 UI contributions.** A module never ships free-standing screens. It contributes to fixed points, each a component in
  packages/ui with typed props: `settings.section` (generated from `settings`, the same rows as today), `nav.item`, `page` (its own
  route), `chat.composerTool`, `inbox.card`, `agenda.layer`. The web app reads the registry's list of enabled modules and their
  contributions; a disabled module's routes redirect like an unknown settings section. Visuals follow the design system with no
  effort from the module.
- **D7 Communication.** Core ↔ module: the typed ports, in process (Effect). Module ↔ module: events only; a module never imports
  another module (enforced by a lint rule on import paths). Module → agents: MCP tools, served through the existing tool path, scoped
  to what the agent may see. Module → outside world: the `http`, `browser` and `secrets` ports. MCP is not the core ↔ module channel:
  consent and permission are guarantees the core enforces, not requests a server may ignore.
- **D8 Data ownership.** A module's tables carry its prefix (`mod_<id>_…`) and its migrations touch only those. It cannot read core
  tables or another module's tables; it reads core data through ports. Every spec of a module has an ownership table (data, owner,
  where), like this one (below).
- **D9 Permissions.** Declared in the manifest, shown in plain words when the person enables the module, stored with the grant. A port
  absent from the grant is absent from the context (not a runtime check that can be forgotten). Widening permissions in a new
  version asks again.
- **D10 Guarantees stay in the core.** Consent, retention, forgetting, and external-guest rules are core services that a module calls
  and cannot switch off. The consent port records who asked, for what, and the answer, and shows a visible indicator while the
  module acts on it.
- **D11 Catalog entries.** The settings list of modules shows each with its auth kind: `none`, `key` (a pasted key), `link` (an
  OAuth or browser sign-in), `local` (something on this computer, such as a CLI or the phone link). One kind per entry keeps the
  sign-in flow generic.
- **D12 Distribution levels.** 1) In-repo modules, compiled with the app, using only the contract (this spec). 2) First-party
  packages loaded by the core. 3) Third parties: own process, tools over MCP, events over a Zorel channel, signed and reviewed. Each
  level starts only when the previous one is stable and has a real second user.
- **D13 Migration order.** Contract and registry with tests first; then suggestions (already self-contained), Telegram channel and
  agenda (own settings, clear events); meeting is born as a module. Each move keeps behaviour identical and its existing tests green.
- **D14 Skills follow the open format.** A module that ships agent skills uses the open Agent Skills folder format (`SKILL.md`),
  not a Zorel-only one, so every engine can read them.

## Ownership

| Data | Owner | Where |
| --- | --- | --- |
| Module manifests | each module | code, packages/contracts types |
| Enabled state, scope, grant, last error | core registry | `modules` table |
| A module's own records | the module | `mod_<id>_*` tables |
| Artifacts (transcripts, reports) | core artifacts port | `artifacts` table, files under the data folder |
| Consent records | core consent port | `consents` table |
| Secrets | core secrets | system keychain / existing secrets store |

## Phases

1. Contract types, registry, lifecycle, lint rule against cross-module imports. Tests: enable, start, fail and retry, disable, refuse
   an unknown contract version, a port missing from the grant is absent.
2. Move suggestions into a module. All suggestion tests stay green.
3. Move the Telegram channel and the agenda.
4. Spec 039 meeting module on the contract (adds the `artifacts` and `consent` ports).
5. Review: which ports earned their keep; delete the ones that did not.

## Verification

- Server and web test suites green after each phase, with no change to existing assertions except moved imports.
- A module that throws in `start` leaves the app working and shows its error in Settings.
- The import lint fails a build where one module imports another.
- A disabled module contributes no route, tool, nav item or event handler (test per contribution point).

## Open questions

- Should a project be able to enable a module that the workspace has not? (Proposed: no, workspace first, then project.)
- Where do module settings live on a team server: per person, per workspace, or both? (Proposed: the manifest's `scope` decides.)
