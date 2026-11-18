# Parity checklist: Routines (apps/web/src/features/new-routine.tsx, flow-*.tsx, schema-*.ts(x), deliver-to.tsx, …)

Inventory of the web (the reference) and what the native client has (2026-11-15). F = apps/web/src/features/,
N = apps/native/src/screens/routines/. Server = apps/server/src/main.ts unless noted; contract =
packages/contracts/src/{flow,index}.ts. "Unverified" = not run, read from code only.

## A. Web inventory

### A1. New routine dialog (F/new-routine.tsx; opened from Routines "New routine", a week slot, an agent page)
- Dialog xl, anchored top (routines.tsx:107-118, 207-209). On an agent page the agent is fixed and the Agent field hidden
  (new-routine:234); title routines.newFor.
- Draft (82-88, 110-135): localStorage zorel.draft.newRoutine.<agentId|any> = {agentId, name, steps, starts, repeat,
  days, time, date, day, watch, lookFirst, destinations}; written while anything is typed; ignored when opened from a
  slot; cleared on Cancel/Create. Restored → "newRoutine.restored" line + "Start over" (221-229, remounts the form).
- Top (230-246): Name (autofocus, ≤80, placeholder routines.namePlaceholder); Agent Select (teammates = !builtin &&
  !archivedAt, avatar per option, search "agents.search"/"agents.noMatch"); default draft → page agent → first teammate.
- Steps list (248-359): cards joined by a line, one open at a time (Card 422-463: tile, title, one-line detail, chevron,
  height spring Fold, warning border when flagged, yes/no tag, indent per split depth ≤4).
  First steps FIRST (58-68): trigger(manual) → agent1 (prompt "") → end1. A slot opens agent1, else the trigger card.
- Trigger card "newRoutine.starts" (251-316): nothing chosen until picked (detail newRoutine.startsEmpty, dimmed).
  ChoiceCards list, 5 options (23-24): time (AlarmClock), arrives (Sparkles), message (Mail), script (Code2), hand (Play),
  each title newRoutine.start.* + hint newRoutine.startHint.*.
  - time → Repeat Segmented weekly | once | monthly | dayStart (44-54, 268):
    weekly: MultiSegmented days Mon..Sun (cron 0=Sun; labels = locale weekday 3 letters, long title) + ghost "Weekdays"
    / "Every day" presets (270-285) + time `<input type=time>` (free minute) → {on:"schedule", cron:"m h * * d,d"} ("*" for 7;
    "" when no day → todo newRoutine.pickDay).
    once: date `<input type=date min=today>` (default tomorrow) + time → {on:"once", date, time}; past → todo newRoutine.past.
    monthly: day Select 1-31 + time → {on:"monthly", day, time}. dayStart: {on:"dayStart"}, no fields.
    Summary text per repeat (newRoutine.summary.*; weekly lists days with Intl.ListFormat, 492-493).
  - arrives / message → WatchFields (A2) with need watch/message; built as {...watch, on:"watch"|"message"} (145); "Test
    now" (TestTrigger) appears once a tool is picked → POST /api/routines/test-trigger {agentId, prompt, trigger} (308).
  - script → Switch flows.panel.lookFirst → {on:"webhook", lookFirst} (311-315). No URL shown here: the token is minted
    by saveFlow (server 1707) and shown on the routine row afterwards (A7).
  - hand → {on:"manual"}.
- Other step cards (318-346): StepFields (A2/A3) per node; actions: + AddMenu (after; on a split: "Add on yes/no" groups,
  end only on a branch, 466-488), trash (not on the main end). Foot "Add a step" inserts after the last main-path step
  (lastStep 71-79). ADDABLE kinds from flow-model.ts.
- Result card (361-390): "Tell me here" SettingRow with neutral badge (always on: delivery.channels=["notify"]), then
  ConnectorDestinations (A6) with onAdding (Create held while one is half added).
- Todo / missing checklist (153-166), first missing wins, each pointing at its card: destination being added → name →
  agent → starts null → weekly no day → once in the past → trigger field (serverId→todo.connector, tool→todo.tool, else
  todo.field) → a step problem "Step title: <missingOf(field) | problem>" → any other validateFlow problem. Shown only
  once typed or Create tried (touched, 168); the warning text is a button opening that card (397-400).
- Foot (394-415): status line (todo, or summary + "posts to <tools>"); ⌘↵ / Ctrl ↵ hint when ready; error line; Cancel;
  Create (pending, disabled when busy or tried && !ready). ⌘/Ctrl+Enter submits from anywhere (211-217).
- Submit (174-193): POST /api/routines {agentId, name, prompt: first non-empty agent prompt (else name), cron:null,
  webhook:false, delivery? {channels:["notify"], connectors}} → PUT /api/routines/:id/flow {graph, baseVersion:null};
  flow refused → DELETE the routine, then error (server message or routines.createFailed). Success invalidates chats.

### A2. Trigger panel (F/flow-panel.tsx:65-99) and WatchFields (259-297)
- When: Select of 8 (manual, schedule, once, monthly, dayStart, watch, message, webhook); changing resets config to {on}.
- schedule: raw cron Input (mono, placeholder "0 9 * * 1-5", hint flows.panel.cronHint). once: date input; monthly: day
  Select + hint dayHint; once/monthly: time input. dayStart/webhook/manual: hint flows.triggerHint.*.
- watch/message → WatchFields: ToolChoice (connector → tool of need watch|message, args reset on pick) + ToolInputs =
  SchemaForm with sources [] (the tool's required args are the engine's: saveFlow flowOk savedArgsProblem, server
  1579-1600, field "args.<name>"). Only once tool+server are set: OtherChannels "more" (202-226: up to 9 extra arg sets,
  each its own SchemaForm, "Channel n", remove, "Add a channel"), Filter Input (≤500, comma words), Every Select
  1/5/15/60 min (default 5), Switch lookFirst. `each` is never set by the UI: saveFlow sets each:true for "message"
  (server 1703).
- TestTrigger (300-346) for every on except dayStart/webhook/manual, only with a routineId: POST
  /api/routines/:id/flow/test-trigger {graph} → TriggerTest {items[{preview, verdict runs|seen|filtered|checked-out}],
  times[], note, first}; shows failed, note, firstLook, next times, "nothing found", items with verdict Badge.

### A3. Tool step (flow-panel:101-125) and the picker (F/tool-picker.tsx)
- ConnectorTool (49-73): connectors = enabled && (global || agent's project); none → text + "Add a connector" (settings
  › mcp). Connector Select with brand mark. ToolOf (75-119): GET /api/mcp/:id/catalog?agentId → tools with cls and state;
  spinner while loading; catalog.error → flows.picker.unreachable (≤160 chars); fit = FITS[need] && usable, sorted by
  LIKELY regex groups then name; best auto-picked when no tool yet; none fit → reason of the first fitting-but-unusable
  tool (why.signed-out|off|read-only|no-access) + fix button (settings › mcp, or agent › tools), else none.<need>. Tool
  Select with the description's first line (≤140) as hint.
- Tool step: picker (need any; args reset) → SchemaForm with sources = earlierValues(graph, id) → Retries Select 0-3
  (default 1) → "Test now" (TestStep 349-383, only with a routineId): POST …/flow/test-step {graph, nodeId} → {output,
  dry, error}; error/dry note/CodeBlock ≤4000; a non-dry JSON output is kept in `samples` (schema-rules:71) for PathPick.
- Other kinds: agent prompt Textarea ≤8000 + CanUse rows (agent, connectors with read/read-write grant); check onlyWhen ≤2000;
  condition rule/input/text-or-question/default branch; approval ask ≤500 + expires 15/30/60/240/1440; end hint.
  StepPanel (19-52) adds Label ≤80 and Remove.

### A4. SchemaForm (F/schema-form.tsx, rules F/schema-rules.ts)
- No properties → flows.form.noInputs. `omit` drops a destination's text field from fields and required (45).
- Header "Arguments" + Segmented Form | JSON; mode persisted in localStorage zorel.argsMode (19-23, 38-43, 56).
- Empty string/undefined deletes the key (46-51). Label = prop.title ?? name, " *" when required; description under;
  fieldProblem under in danger (fieldProblem 17-26: required, integer "whole", minimum, maximum; refs skipped).
- kindOf (7-14): enum → choice Select (+ "unset", value mapped back to the enum's typed value); boolean → Switch;
  number/integer → number input; array of string/number/integer → comma list (listOf: numbers parsed unless items
  string); string or no type → text; anything else → JsonField (Textarea 4 rows mono, badJson while unparsable).
- From an earlier step (92-115): Link/Unlink IconButton when sources exist → {$from: last source}; FromStep Select of
  sources; when the source gives data (trigger/tool), PathPick (119-135): paths from the tool's outputSchema (catalog)
  ∪ the last test sample (pathsFromSchema/Sample: depth 3, ≤60, arrays read item "0"); Select with "whole value" (keeps
  a typed unknown path) or a free Input (placeholder pathHint) when no paths. Result {$from, path?}.
- Ids by name (ByName 181-206): when the field name ends in id/Id/ID and the same connector has a read tool whose name
  holds list|search|get plus the thing's singular/plural (listToolFor, contract flow.ts:246-262; "channel_id" →
  list_channels first). Shows Input + "Pick" button; on press POST /api/mcp/:serverId/options {tool, args:{}} (server
  918-929: tool must be cls read; calls it with no args; watchItems of the result → {id: first of id|key|uid|number,
  label: first of name|title|label|display_name|displayName}, ≤500; tool error → []). Non-empty → Select (keeps an
  unknown current id as an option); empty/failed → flows.form.pickFailed.

### A5. JSON args editor (F/json-args.tsx, lazy loaded)
- CodeMirror: json(), jsonParseLinter (syntax), closeBrackets, history, line wrap, placeholder `{ "…": … }`, app tokens.
- Completions (73-91): after `"key":` → enum values or true/false; after `{`/`,` → unused property names (`"k": `),
  detail type|enum and "*" when required, info = description, required boosted.
- Lint (93-105) = argProblems (schema-rules:39-53): not an object; missing required (on the opening brace); unknown key
  (warning on the key); enum oneOf; wrong type (integer accepted as number); then fieldProblem (whole/min/max). $from refs
  skipped. Hover (107-128): "key · type · required" + description.
- Only text parsing to a JSON object becomes the new args; else hint flows.form.badJson (else jsonHint). Keyed by tool.

### A6. Destinations and routine settings (F/deliver-to.tsx, routines.tsx:381-451)
- ConnectorDestinations (20-69): rows "<connector> · <tool>" + deliver.into field, Switch inThread, remove; "Add"
  row (≤3) → in-place NewDestination with "Back"; hint deliver.hint.
- NewDestination (71-122): ConnectorTool need post (write && textFieldOf); textField = textFieldOf (one required
  text|content|message|body string) else Select among string props; none → deliver.noText; other inputs via SchemaForm
  (omit = textField, ids by name); preview line; "Test" (only with routineId) POST /api/routines/:id/delivery/test
  ConnectorDestination → output CodeBlock or server message; "Add this" disabled until every other required arg set.
- RoutineSettings: tell Select something|every|brief; where MultiSegmented notify|telegram|page; page Select (user,
  project, agent scope) required when page picked; urgent Switch; lookFirst Switch only when watch or token; destinations;
  routines.outsideNote; PATCH /api/routines/:id {tell, delivery, urgent, lookFirst}; error = server message.

### A7. Routines page, rows, webhook, run now, history (F/routines.tsx)
- Header: Week | List Segmented (zorel.routinesView) + New routine (or "Add an agent" when no teammate). List = agenda
  (154-184): days (today/tomorrow/date) with time column, then events / onDemand / off.
- Row (233-314): time, avatar, name, hint = agent · when (watching "<tool> on <server>", dayStart, next, onDemand) · last
  status; Edit steps, Run now (POST /api/routines/:id/run, failure line routines.runFailed), ⋯ (Edit steps, Open chat,
  History, Settings, Open agent, Copy webhook URL when token, Delete with confirm), on/off Switch (PATCH enabled).
- Webhook: hookOf = `${origin}/api/hooks/<token>` (375); copied from ⋯; on the agent page a row with a token shows
  `POST <url>` in mono (297). The token exists once the flow's trigger is webhook (saveFlow mints/keeps it, server 1707).
- Sheet from the week (318-372): agent, when, switch, the pressed run, Run now / Edit steps / Open chat / Settings in place,
  history. History (455-502): 50 per page, "Show more" (before=createdAt), "Clear history" with confirm (DELETE …/runs).
- Editor page (F/flow-editor.tsx): back, name, unsaved/savedVersion/notSaved, Save disabled when clean or invalid;
  draft zorel.draft.flow.<id> per base version with "restored" notice + Discard; FlowInvalid opens its step; FlowConflict
  notice + Reload. Run trace (F/run-trace.tsx): 2 s polling while live, resolve again/skip/stop.

## B. Gap table (native verified by reading N; line refs are N/ unless prefixed)

| Item | Web | Native |
|---|---|---|
| New routine: entry points | page, week slot, agent page | partial: page (app.rs:860), week slot (week.rs:464); no agent-page section (screens/agent_page* has no routines) |
| New routine: model | name + agent + steps list + result card, saved as flow v1 | partial: name, agent, one prompt, when (create.rs:137-183); POST /api/routines only, no saveFlow (212-223) → routine has version null until first editor Save; then opens the editor (232-243) |
| Starts: time/weekly days | any day set + presets, free time | partial: presets Mon-Fri / every day / the slot's day only (104-121, 297-301); time Select every 30 min (122-135) |
| Starts: once / monthly | yes | missing in dialog (WHEN 262-266); present in editor (fields.rs:263-302) |
| Starts: dayStart / hand | yes | present (create.rs:219-221, WHEN) |
| Starts: arrives / message (watch) | WatchFields + test | missing in dialog; editor only |
| Starts: script (webhook) + lookFirst | yes | missing in dialog; editor has "webhook" on + hint only (fields.rs:358) |
| Test trigger for a new routine | POST /api/routines/test-trigger | missing |
| Steps in the dialog (add/remove/split) | yes | missing (editor only) |
| Result card / destinations at create | yes ("Tell me here" + ≤3) | missing (editor delivery card only) |
| Todo checklist / flagged card / ⌘↵ | yes | missing: Create just disabled until agent+name+prompt (184-186); no ⌘↵ handler found in create.rs |
| Prompt required at create | no (falls back to name) | stricter: required (186) |
| Draft + "Start over" | localStorage per agent | missing |
| Create error text | server message | partial: generic routines.createFailed (246) |
| Editor trigger: When select, 8 kinds | yes | present (fields.rs:220-248) |
| Editor schedule | raw cron input | different/ahead: day chips + 15-min time + "cron" escape (fields.rs:366-488) |
| Editor once date | date picker, min today | partial: free text Input, placeholder 2026-12-24 (fields.rs:263-270) |
| Editor once/monthly time | free time | partial: Select every 15 min (fields.rs:248-258) |
| Watch: connector + tool picker | yes | present (fields.rs:708-834) |
| Watch: tool's args form | yes | present only in the working tree: fields.rs:309-310 are uncommitted (2026-11-15); HEAD 02d9f8d8 had none |
| Watch: more channels (≤9) | yes | missing (no "more" anywhere in N) |
| Watch: filter / every / lookFirst | yes | present (fields.rs:311-354); filter ≤500 not capped client-side |
| Watch: each | server-set for message | n/a (server sets it) |
| Test trigger in editor | yes | present (fields.rs:360-362, 1159-1223, 1227-1315); verdict as plain text, not a badge |
| Picker: no connectors | text + "Add a connector" | partial: text only (fields.rs:723-725) |
| Picker: why none usable + fix button | reason of first fitting tool + fix route | partial: reason of first unusable tool of any kind (777-780), no fix button |
| Picker: likeliest tool auto-picked | steps, watch, destinations | partial: graph nodes only; the destination being added is skipped (pick_likely_tools 837-866 iterates g.nodes; DEST lives in self.adding) |
| Picker: tool hint (description) | yes | present (793-809) |
| Tool step: retries / test step | yes | present (681-705, 1190-1223) |
| Test step keeps sample for paths | yes | missing |
| SchemaForm field kinds | choice/boolean/number/list/text/json | present (input_kind 106-119, literal 1034-1156) |
| Required mark / description | yes | present (1014-1029; description capped 200 chars) |
| Per-field problems (required, whole, min, max) | yes | missing |
| Form / JSON mode toggle | yes, persisted | missing |
| JSON args editor (completions, lint, hover) | yes | missing |
| From earlier step ($from) | Select + path | partial: Select of sources only (990-999); no path picker or path input; re-picking drops an existing path |
| Ids picked by name (listToolFor + /api/mcp/:id/options) | yes | missing (no /options call in N) |
| Catalog outputSchema | read for paths | missing (CatalogTool has no outputSchema, editor.rs:48-57) |
| Other step kinds (agent/CanUse, check, condition, approval, end, label) | yes | present (fields.rs:165-214, 490-679) |
| Steps list: add/remove/split/move | drag handle | present; move by up/down arrows (editor.rs:619-730) |
| Editor save / FlowInvalid opens step / conflict reload | yes | present (editor.rs:261-341, 405-412, 452-480) |
| Editor unsaved draft across leaving | localStorage per version | missing (Discard reverts to saved only, 343-352) |
| Delivery: tell/where/page/urgent/lookFirst | settings dialog | present inside the editor's last card, saved with Save (delivery.rs:128-340, editor.rs:274-293) |
| Delivery save error | server message | partial: generic routines.saveFailed (editor.rs:333) |
| Destinations list, inThread, remove, ≤3 | yes | present (delivery.rs:343-455) |
| Add destination: text field, other args, test, add | yes | present (457-623); test error = generic testFailed (618) |
| Webhook URL shown / copied | row `POST url`, ⋯ Copy | missing (no hooks/token display in N) |
| Run now | row, ⋯, sheet | present (mod.rs:188-203, 397-433, sheet.rs:126) |
| Row hint "watching tool on server" / next | yes | partial: agent · last only (mod.rs:301); sheet when_of says generic "watch" (sheet.rs:31) |
| ⋯ Settings | yes | n/a: settings live in the editor |
| History: 50/page "Show more", Clear history | yes | partial: first page only (sheet.rs:53-62), no clear |
| Week view | yes | present (week.rs) – not re-verified in depth |
| Run trace (live 2 s, step output, resolve) | yes | present (flow/trace.rs:28, 506, 528) – not re-verified in depth |

## C. Native bugs noticed (verified in code, not run)

1. Watch/message trigger without args form (the suspected bug): real on HEAD; fixed only by the uncommitted
   fields.rs:309-310 (args_form with an empty graph). Until committed, a watch on a tool with required inputs saves
   into FlowInvalid "This field is required." (field args.<name>, server 1593) with no field to fill. Note: native has no
   "more" channels, so only the primary arg set is editable.
2. args_form shows "toolGone" while the catalog is still loading or failed (fields.rs:877-883: any non-Ready catalog →
   tool None → flows.panel.toolGone). Web renders nothing while loading.
3. From-step pick drops `path`: choosing a source writes {"$from": v} (fields.rs:997), losing a path set on the web;
   and no way to set one, so "items.0.id"-style references cannot be authored natively.
4. Number/list typing: an unparsable number removes the arg silently (typed 1332, set None at 1117-1119); no error shown.
   Integers are sent as f64 (json!(f64)); serialises as e.g. 5.0 (accepted by JSON number rules; unverified against
   every connector).
5. Picker "why" reason ignores the need (fields.rs:777-780): may cite a write tool's state for a watch.
6. Destination tool not auto-picked (C: pick_likely_tools skips DEST, fields.rs:837-866), unlike steps and the web.
7. New routine saves a spec-012 routine (no flow version) (create.rs:212-223): until Save in the editor its runs carry
   version null (no step trace; history "Open" goes to chat). Web always writes v1.
8. Text limits not enforced client-side: filter (500), prompt (8000), check (2000), approval (500) are accepted by the
   inputs and refused by the server with a generic message (editor.rs:328 when not FlowInvalid; unverified which tag).
9. editor tool_servers dedups only adjacent ids (editor.rs:203 `dedup` without sort); harmless because load_catalog
   skips Loading/Ready (216-218).
