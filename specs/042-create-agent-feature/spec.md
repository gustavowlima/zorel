# 042 Create agent as a platform feature (no Zorel agent)

Status: draft, 2026-12-06. Owner decision (verbatim, pt-BR): "acho melhor nao ter isso de agente zorel podemos ter um
opcao criar agente mas ele nao precisa estar em agentes e nao salva o contexto e mensagens é um recurso da plataforma ,
mas claro que posso criar um agente por outro qualquer agente". Builds on 041 (agent membership).

## Goal

Drop the built-in agent "Zorel" (`builtin: "zorel"`). Creating an agent becomes a platform feature: describe it,
get a draft, edit, confirm. No agent row, no chat, no messages, no memory, no history. Any agent may still propose
new agents through a tool, always through the person's approval card (no new permission).

## Rule

- Platform "Create agent": one stateless model call drafts profile(s) → same proposal card as today → person edits →
  confirm → agents created. Persists only the created agents (and their audit rows).
- No agent named Zorel anywhere: not in Agents list, not callable, no `@zorel` handle reservation, no direct chat.
- Agent tool: `zorel_list_agents` / `zorel_read_agent` stay for every agent (context.ts:231 delegation relies on
  list). `zorel_create_agent` / `zorel_update_agent` stay offered to every agent, as today (open.ts:122); every
  create/update waits on the person's approval card (unchanged). No new permission (D1, owner 2026-12-06).
- Created by a tool: added to the place of the creating chat (channel: `chat.agentIds`; project chat: `project.agentIds`),
  valid under 041 because the creator is in that place. Created by the platform: added to the place it was opened
  from (`?project=` / `?chat=`), else no place ("Nowhere yet", per 041).
- `installer` builtin (spec 017, hidden): OUT of scope, untouched. Every `!a.builtin` filter stays (it still hides it).

## Defaults chosen (owner may flip)

| # | Default | Flip |
|---|---|---|
| D1 | DECIDED (owner, 2026-12-06): no `permissions.team`. Every agent keeps `zorel_create_agent`/`zorel_update_agent`, always through the approval card | — |
| D2 | list/read team tools free for all | gate them too |
| D3 | drafter model = client's `builderModel(models)` pick, sent in the request | server-chosen cheap model |
| D4 | DECIDED (owner): drafter tokens: not recorded under any agent; only logged (`Effect.logInfo` with tokens) as platform work, like other `ask` callers (chat-git, worker router) which record nothing today | add a platform row to Usage (needs a usage source with `agentId: null`) |
| D5 | `zorel_guide` tool + `zorel-guide.md` deleted (only Zorel had it) | keep as a tool any agent may get |
| D6 | revising a draft = new stateless call with previous draft + the person's text (client holds state); fields the person edited are sent as `locked` and never overwritten by the reply | — |
| D7 | proposed access capped at `workspace` (what Zorel had) for the platform drafter; tool path keeps `narrower(turnAccess, agent.access)` | — |

## Removed: inventory (grep 2026-12-06; `zorel-specific` only)

Server
- apps/server/src/team.ts:459-492 `ZOREL` profile, `GUIDE_TOOL`, `ZOREL_TOOLS`; :494-502 `zorelModel` (only caller http/agents.ts); :2-3 header comment; :469-470 guide text in ZOREL.instructions (gone with it).
- apps/server/src/zorel-guide.md (D5).
- apps/server/src/http/agents.ts:10 imports ZOREL/zorelModel; :15 `BUILDER_KEEP_MS`; :17 `ZOREL_PICKED`; :19 `ZOREL_EDITABLE`; :50-52 `@zorel` handle clash (use `{ agents: [], teams }` → only teams clash, or all agents per 041 memory "handles unique workspace-wide": keep 041's rule); :69-86 `ensureZorel` + startup call; :131-135 update guard; :151-163 `builder` handler; :186 restore guard; :195 remove guard.
- apps/server/src/http/chats.ts:74-76 Zorel-never-joins-other-chats guard.
- apps/server/src/route-helpers.ts:37 `a.builtin === "zorel"` exemption in validAgents.
- apps/server/src/turn-tools/open.ts:22 (ZOREL_TOOLS import), :67-68 `only` set; `only` param use in turn-tools/team.ts:112-115 `guide` module (delete) and its registration.
- apps/server/src/turn-tools/team.ts:11 guide import; :18-22 comments + `builtin === "zorel"` caller cap → always `narrower(...)`.
- apps/server/src/runtime/run-turn.ts:122 (Zorel refuses native writes), :170 (no web search for Zorel).
- apps/server/src/schema.ts:54 enum → `["installer"]`.
- apps/server/src/turn-tools/tasks.ts:14,59 and context.ts:231 mention `zorel_list_agents`: KEEP (tool stays).
- Not Zorel-the-agent (leave): approval-words.ts `what: "zorel"`, desktop-apps.ts/http/settings.ts `isZorel` (app process), skills.tsx `kind: "zorel"`, engines `GATEWAY = "zorel"`, cli/versions keeper, chat.ts:400 and bundle.ts:151 `!a.builtin` (installer), agent-teams.ts:17,29.

Contracts / client
- packages/contracts/src/entities.ts:182-184 `builtin` literal → `["installer"]`, comment.
- packages/contracts/src/api.ts:138 comment, :147 `builder` endpoint.
- packages/client/src/api/agents.ts:43 `builder`.
- events.ts:53,234: comments name `zorel_create_agent` (tool stays): only drop "the Builder's panel" wording.

Web
- apps/web/src/screens/agents/builder.tsx (whole file; replaced by draft page), index.tsx:13 route.
- apps/web/src/screens/agents/new-agent-menu.tsx:15 `builderPath` → `/agents/create`; labels unchanged.
- apps/web/src/screens/projects/agents-tab.tsx:55-56 `/agents/builder` → same new path.
- apps/web/src/screens/agents/rules.ts:13 `isZorel`, :406 zorel text branch; :77 `builderModel` KEEP (onboarding/index.tsx:63,94 uses it).
- apps/web/src/screens/agents/agents-list.tsx:2,76-83,102,119-125 Zorel row/count.
- apps/web/src/screens/agents/agent-row.tsx:9,29,36-42.
- apps/web/src/screens/agents/agent-page.tsx:20,30-31,88,95,110-115,140-179 `zorel` branches (tabs, payload, subtitle, menu).
- apps/web/src/shell/crew.ts:16 `isZorel`.
- apps/web/src/shell/rules.ts:81 filter of Zorel's proposals out of needs-you (now every proposal counts); :56-59 words KEEP.
- apps/web/src/screens/chat/chat-screen.tsx:73-78,88-89,172-195,227 Builder mode (`builder`, `builderBusy`, `decideProposal`), chat-context.tsx:41,67.
- apps/web/src/screens/chat/rows/builder-rows.tsx: `IntroRow` (delete), `ProposalRow`/`CreatedRow` → extract the card body into a prop-driven `ProposalCard` (no chat ctx); timeline-row.tsx:5,41-42 `intro`/`proposal` kinds removed; model/rules.ts:49-50 `proposalOf` (builder-only, delete), :153-157 KEEP.
- apps/web/src/screens/chat/rows/agent-card.tsx:18-33 zorel branches.
- model/builder.ts (`factsOf`, `overridesOf`, `ProposedAgent`) KEEP, reused.

Mobile
- apps/mobile/src/agents.tsx:3,57 "New agent" opens Zorel's chat.
- apps/mobile/src/view.ts:117-118 needs-you filter.

Tests touching it (update or delete cases): server agent-teams, access-matrix, team, agents-only, main; web shell/rules, shell/crew, settings invite, tasks/rules, memory/rules, chat/composer/rules, chat-extras, projects/rules, agents/rules, agents/agents; mobile view; client memory.

i18n (packages/i18n en.ts + pt-BR.ts): remove `agents.zorelDescription`, `builder.introBody`, `builder.suggest.*`,
`builder.conversation`, `builder.everyProject`, `builder.title` (if unused after); keep `builder.proposal`,
`builder.createAll`, `builder.createNamed`, `builder.discard`, `builder.editFirst`, `builder.teamHint`, `builder.powerCount`,
`builder.created`, `builder.createdHint`, `builder.noModel*`, `builder.failed*`, `builder.openProviders`, `builder.manual`.
`builder.proposedBy` reworded (no "by Zorel"). Add `create.title`, `create.describe`, `create.placeholder`,
`create.draft`, `create.drafting`, `create.revise`, `create.failed`, plus the `newAgent.*` and `templates.*` namespaces (see New agent modal).
Gate: i18n index.test (same keys both locales).

Inventory: ~60 sites in ~35 files (server 13, contracts/client 4, web 18, mobile 2) + 17 test files + i18n.

## Added

Server + contracts
- `POST /api/agents/draft` `{ description: string(1..4000), model: ModelId, projectId: Id|null, previous?: ProposedAgent[], note?: string, locked?: Partial<{ name, title, description, instructions, model, effort, access }> }`
  → `{ agents: ProposedAgent[] }` (same shape events.ts uses for the card). Handler: prompt (English, from the old
  ZOREL.instructions steps 1-4 + existing agent names/titles to avoid duplicates + JSON schema) → `ask(model, text)`
  (chat.ts:212, `reachOf(dataDir, "_ask")`, no tools, no history) → parse JSON → `createInputs(args, { access: "workspace", ... }, mcpServersFor(projectId))`
  (team.ts) to validate/clamp exactly like the tool. Bad JSON / engine error → typed `DraftFailed` (no stacktrace).
  Writes nothing (no chat, message, memory, usage row, audit). Authorization: same as `create` (whoever may create agents).
- Confirm: client calls existing `POST /api/agents` per approved draft (with overrides applied client-side), then the
  existing place APIs (chat PATCH agentIds / project PATCH agentIds) when opened from a place. No new endpoint.
- team.ts apply (tool path): after create, add each new agent to the creating chat's place (see Rule). Verify the
  current apply first; keep it if it already does this.
- Startup (dev, no migration, user rule): one pass in the agents layer where `ensureZorel` ran: delete agents with
  `builtin = 'zorel'` and the chats whose `agentIds` is exactly `[thatId]` (`removeChat` + `runtime.release`). Mark
  `HACK:` with "remove after 2027-01". Nothing else reads the rows.

Web
- No `/agents/create` page: one flow only, the **New agent modal** (section below), opened in place with the
  context (`project` / `chat`) passed as props. `ProposalCard` is still extracted from builder-rows (the approval
  card for agent proposals in chats keeps using it).
- Entry points: Agents header split button + chevron menu (new-agent-menu.tsx), Agents empty state, project Agents tab
  and "+" (already via NewAgentMenu), channel "add agent" picker gets a "Create agent" item (041 member picker) passing `?chat=`.
- Proposals from agents in normal chats: existing approval card + `shell/rules.ts` words; they now count in needs-you.

Mobile (owner, 2026-12-06): no create flow on the phone. Only stop showing Zorel: "New agent" (agents.tsx:57) no
longer opens Zorel's chat; the entry is removed (agents are created on the desktop).

## New agent modal (marketplace)

Owner (pt-BR, 2026-12-06): "ao clicar na opcao Novo agente vamos mostrar um modal tipo marketplace com agentes já
prontos ... mas nao quero esse layout vamos fazer um layout mais organizado e intuitivo" and "a opcao do zero aparece
de primeiro me diga o que voce precisa que ele faca, e ter opcao tbm eu mesmo quero criar que ele vai preenchendo".
Prototype (awaiting approval): scratchpad HTML `new-agent-modal.html?s=<state>` using the real `tokens.css` and the
real `ringsOf` faces; screenshots of every state next to it in `shots/`. Catalog: `catalog.md` (this folder).

Goal of the person: a useful teammate in under a minute. One flow, one dialog, two steps.

Shape
- Dialog `min(920px, 100% - 48px)` × `min(680px, 100% - 48px)`, radius dialog (24), surface, strong hairline, overlay.
  Header and footer fixed; only the body scrolls (sticky footer). Under 720px wide the grid drops to 2 then 1 column
  and the chips scroll sideways (never wrap).
- Step 1 Browse: title "Novo agente" + one-line hint + close. Toolbar: `SearchInput` (role, name, line, tags) and
  category chips as one segmented capsule: Todos, Produto e tecnologia, Clientes, Vendas e marketing, Operações, Pessoal.
  Body: **"Do zero" is always first** (also while searching or filtered): a full-width row, distinct from templates
  (40px icon tile with +, strong hairline, "Me diga o que você precisa que ele faça, ou preencha você mesmo", secondary
  "Começar"). Then "Todos" shows one titled group per category ("Clientes 3"); a chip or a query shows one flat group.
  Footer: quiet link "Importar de arquivo" (the existing agent-file import, `useAgentImport` in screens/agents/transfer.tsx; Zorel has no import from other apps) left, Cancelar right.
- Template card: opaque (canvas tone on the surface dialog, hairline), radius card 20, min-height 128, 14px padding:
  32px `AgentFace` from the name, **role** as the title (600), the name under it (muted), the one-liner (2 lines max,
  min 2 lines reserved so rows align), up to 3 tags (connectors/abilities, 20px, radius tag). Grid
  `repeat(auto-fill, minmax(260px, 1fr))` → 3 columns at full size. Hover/focus only change tone and border: nothing
  moves or resizes on selection. No first-message preview: it costs height for little, and the review step shows the
  real instructions.
- Step 2 (template review and Do zero share one form, `AgentForm`): header with Back; body is a 600px column: face +
  name (live), then Nome, Função, O que faz (editable), Instruções completas (folded, line count), Modelo (model
  picker trigger) + Raciocínio (`StepSlider`), Acesso (Select: workspace / ask; full not offered here), Vai usar
  (Web, Navegador switches; each suggested connector as a row with "Conectar" when not connected: creating works
  without it), Onde vai trabalhar (041: an explicit "Adicionar a #canal / <projeto>" switch, on when opened from a
  place; off or absent → "Nowhere yet"). Footer: Voltar, Cancelar, solid primary "Criar <Nome>" ("Criar agente" while
  unnamed). Create = `agents.create` then the place PATCH; then navigate to the agent page.
- Do zero step: above the form, a prompt box "Me diga o que você precisa que ele faça…" / "Tell me what you need it
  to do…", a divider "ou preencha você mesmo", and the same form, **editable from the start** (no extra choice screen).
  - Trigger: explicit. Enter (Shift+Enter = new line) or the "Preencher" button calls `POST /api/agents/draft`.
    Not a debounce: each draft is a paid model call, half-typed text drafts badly, and fields changing while typing
    elsewhere is unstable. After the first draft the button reads "Refazer rascunho".
  - Progressive fill: fields fill in order (name, role, what it does, instructions, model/effort, access, tools),
    ~60ms apart, opacity + 4px translate (transform/opacity only; instant under reduced motion); pending fields show
    a quiet bar. "Parar" cancels the request (the fields already filled stay).
  - Field source (client state per field: `empty | draft | mine`): a label on the right of the field label, text only,
    no icon: "Do rascunho" (dim) or "Seu" (secondary). **Rule: a field the person edited (`mine`) is never overwritten
    by a draft.** Redo sends `{ description, previous, locked: { <field>: value } }`; the server uses the locked values
    as given context and the client applies only non-`mine` fields of the reply (defence in both places). Clearing a
    field by hand keeps it `mine`; there is no reset-to-draft per field (YAGNI).
  - Manual only: the person can fill every field and press Create without ever drafting; it works with the draft
    route down (Create only needs `agents.create`).
  - Create enabled when name and instructions-or-description are non-empty and no draft is running.
- States: browse, filtered, search results (match highlighted on the accent-soft wash), search empty (`EmptyState`
  "Nenhum modelo para “x”" + "Criar “x” do zero" which opens Do zero with the text in the prompt), drafting, draft
  error (`Notice` in danger tone inside the step: "Não deu para preencher agora…" + Tentar de novo; the text and all
  fields stay), no model available (reuse `builder.noModel*` in place of the prompt; the manual form still works).
- Keyboard: focus starts in search; ↓ from search enters the grid (Do zero first); arrows move by card in grid order
  (roving tabindex), Enter opens, Esc closes on step 1 and goes Back on step 2 (Esc in a dirty Do zero asks nothing:
  Back keeps the state until the dialog closes). ⌘Enter on step 2 = Create.
- Copy: plain, professional, pt-BR first with en equivalents; roles are job titles, no puns, no "AI"/sparkles.
- i18n: `newAgent.*` (title, hint, search, all, scratch.*, prompt.*, fill, redo, stop, source.draft, source.mine,
  form.*, where.*, create, createNamed, empty.*, error.*, import) and `templates.cat.<id>`, `templates.<id>.role|line`;
  both locales (index.test gate).
- Code: `packages/contracts/src/agent-templates.ts` (data + English instructions);
  `apps/web/src/screens/agents/new-agent/` (`new-agent-dialog.tsx`, `browse.tsx`, `template-card.tsx`,
  `agent-form.tsx`, `use-draft.ts`, `rules.ts` with pure `mergeDraft(fields, sources, reply)`), kebab-case. Entry
  points: Agents header "Novo agente", Agents empty state, project Agents tab "+", channel member picker "Criar agente".

Tests (modal)
- contracts: templates have unique ids, every category used, connector ids exist in the web connector catalog.
- web rules: `mergeDraft` never overwrites a `mine` field and fills `empty`/`draft` ones; redo request carries `locked`.
- web: Do zero is first in browse, filtered and search; search empty shows EmptyState and "Criar do zero" carries the
  text; template → review → Create calls `agents.create` with the template values and the place PATCH when the switch
  is on; manual-only Create succeeds with `agents.draft` rejecting; draft error keeps typed fields; Esc closes/back.
- server: `draft` with `locked` returns those values unchanged in the proposal.

## 041 interplay

041 keeps "Zorel callable everywhere" as an exception (route-helpers.ts:37, chats.ts:75, memory server.md 041 line).
Removing the agent removes the exception: 041 becomes exceptionless. If 041 lands first, phase 1 deletes those
branches; if not yet merged, rebase phase 1 on it (do not edit files the 041 agent holds open concurrently).

## Tests

Server (bun test)
- draft route: stubbed engine returns JSON → 200 with valid `ProposedAgent[]`; counts of agents/chats/messages/memories/usage rows unchanged after the call; bad JSON → DraftFailed; access clamped to workspace.
- tool path: any agent calls create → proposal card, approve → agent created and in the chat's place; reject → nothing created.
- startup: a seeded `builtin: "zorel"` agent + its direct chat are gone after boot; installer untouched.
- update/remove/restore no longer special-case anything (old Forbidden tests deleted).
Web (vitest)
- agents list: no Zorel row, count = teammates.
- New agent modal: see its own Tests list below.
Mobile (vitest/bun test as the package uses): `needsYou` keeps every proposal; no "New agent" entry, nothing names Zorel.

## Risks

- Drafter JSON from a CLI model may be malformed → parse leniently (first `{...}` block), one retry max, then DraftFailed.
- 041 concurrent edits in route-helpers.ts, chats.ts, agents-list.tsx, agent-row.tsx: sequence after 041 merges.
- Old Builder chats (hidden or Zorel direct chats) vanish on boot: acceptable in dev.

## Plan (one agent per phase; gates: `bun check -p <tsconfig>` never tsc, `bun test` server, vitest web/mobile)

1. DONE 2026-12-06. Server + contracts + client: entities `builtin`, api `draft` (remove `builder`), client
   `draft`, http/agents.ts cleanup + startup purge, draft handler (with `locked`), team.ts place on create, run-turn.ts, chats.ts,
   route-helpers.ts, schema enum, delete GUIDE/ZOREL/zorel-guide.md, server tests. Gates: `bun check -p apps/server/tsconfig.json`, `-p packages/contracts/tsconfig.json`, `-p packages/client/tsconfig.json`, `bun test` in apps/server.
   Done as built: `agent-templates.ts` + test and i18n `templates.*` also landed here (moved from 2b). Draft input is
   `{ request, model, projectId?, previous?, locked? }` (no `note`: the new request is the note); reply agents carry
   `effort`; `locked` applies to the first agent and comes back verbatim; malformed reply → one retry → `DraftFailed`
   (422). Kept for phases 2/3 to delete: contracts `Agent.builtin` literal `"zorel"` (web crew.ts/rules.ts/agent-card.tsx/
   chat-screen.tsx and mobile agents.tsx/view.ts compare with it) and client `engine.agents.builder` (web builder.tsx;
   the route is gone, it 404s). Tool path now also adds created agents to the channel (outside a project).
2. DONE 2026-12-06 (web). Web cleanup: extract `ProposalCard`, remove Builder mode/rows/isZorel branches, i18n removals (both locales).
2b. DONE 2026-12-06 (opened via `?newAgent=`, NewAgentHost in frame.tsx; ProposalCard kept in chat as proposal-row.tsx, now for any agent). Web New agent modal: `agent-templates.ts` (contracts) + test, `screens/agents/new-agent/` (dialog, browse,
   template-card, agent-form with field sources, use-draft hook), entry points, i18n `newAgent.*`/`templates.*`.
   Prototype: Doop not used; HTML prototype (see modal section). Gates: `bun check -p apps/web/tsconfig.json`, vitest apps/web, i18n test.
3. DONE 2026-12-06. Mobile: remove the New agent entry (no Zorel chat), view.ts filter, tests. Gates: `bun check -p apps/mobile/tsconfig.json`, mobile tests.
4. Memory: server.md/web.md/mobile.md `current` + changelog; strike "Zorel callable everywhere" from the 041 lines.

## Open questions (owner)

Answered 2026-12-06: drafter cost only in the log (D4); mobile gets no create flow, only Zorel removed; agents keep
create/update through approval with no new permission (D1).
- Approve the modal prototype (layout, Do zero first, explicit Preencher trigger).
- Template names: keep short first names (Ada, Teo...) prefilled, or name by role only?
- Catalog: 18 templates in 5 categories (catalog.md): cut, add or rename any?
