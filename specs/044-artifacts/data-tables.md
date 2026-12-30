# Data tables (removed)

**Removed 2026-12-31 (owner's decision): there are three editable kinds, document, sheet and board.** A sheet already had check boxes,
dropdown lists, dates, colour rules, filters and sorting, so a second grid only confused people. What is left of this spec: a document
can own a sheet and show it in place (section 7; the block is still saved as `dataTable`, `"as":"table"`), and `sheet-core/table-file.ts`
reads the old `zorel-table` versions as workbooks. `apps/server/src/artifacts/tables-to-sheets.ts` turns the saved tables into sheets at start.
The rest is kept as the record of what was built.

Status: proposal, 2026-12-07. Nothing built yet. Goal: a fourth editable artifact kind, `table`: a database of **records** with typed
columns (text, select with coloured tags, multi-select, person, date, number, checkbox, link, relation later), several **views** of the
same records (filter, sort, search, hidden columns), and a "New record" button. Same shell, live room, sharing, versions, agent tools
and embed references as the other kinds.

## 1. Why a new kind and not the sheet

A sheet is a grid of cells addressed by position (A1), with formulas and free content in every cell. A table is a list of records
with a schema: a row is a record with an id, a column has a type and options, and values are validated by that type. Different
identity (row id, not position), different operations (add field, change type, set option colours) and different views. Reusing the
sheet would force a schema on a model that is deliberately schemaless. Shared pieces are reused, not forked: the live room and
persistence (Yjs), the shell, `ColorPicker`, the dock and menu components, sort/filter helpers where they fit.

## 2. Model (`packages/table-core`, pure TS, like board-core / sheet-core)

```
Table = {
  fields: Field[]                       // ordered, ids stable
  records: Record[]                     // ordered by creation; views sort for display
  views: View[]
}
Field  = { id, name, type: "text"|"longtext"|"number"|"select"|"multi"|"person"|"date"|"checkbox"|"url",
           options?: { id, label, color }[]       // select / multi; colour is a palette token
           width?, wrap? }
Record = { id, cells: { [fieldId]: Value }, createdAt, createdBy }
View   = { id, name, filter: Condition[], sort: { field, dir }[], hidden: fieldId[], order?: fieldId[], widths?: {...} }
Condition = { field, op: "is"|"isNot"|"contains"|"empty"|"notEmpty"|"gt"|"lt"|"before"|"after", value? }
```

- Values are typed per field: select stores an **option id** (renaming or recolouring an option does not touch records), person stores
  a person/agent id, date an ISO day, number a finite number, text a string (rich text later).
- JSON file `zorel-table` v1, deterministic key order, one record per line (diffable), a `MIGRATIONS` table like the board.
- Yjs mapping: `fields`, `views` as Y.Arrays of Y.Maps; `records` as a Y.Map by id plus an order Y.Array; each cell a plain value so
  two people editing different cells of one record never conflict (a cell is last-writer-wins).
- Strict reads: an unknown field type opens read-only, never silently dropped (same rule as the board).

## 3. Web (`apps/web/src/artifacts/editors/table`)

- **Toolbar** (as in the reference screenshot): view tabs (add / rename / delete), filter, sort, search, "…" (hide fields, export),
  "New record" primary button. Filter and sort are per view and saved with it; search is local and not saved.
- **Grid**: virtualised rows with variable height (wrapped long text), header with a type icon per field, resizable and reorderable
  columns, sticky first column. Keyboard: arrows move, Enter edits, Esc cancels, Tab next cell, Space toggles a checkbox.
- **Cell kinds** via one dictionary `CELLS[type] = { render, edit, compare, matches, parse, format }` (no chain on the type): the
  grid, filter, sort, paste and export all go through it, so a new type is one entry.
- **Select editor**: a popover with search, the options as coloured tags, "Create <text>" inline, edit options (rename, colour via
  the shared `ColorPicker`, delete with a "N records use this" warning). Multi-select shows several tags.
- **Detail**: Enter or the expand button on a row opens a side sheet with all fields of the record (the place for long text).
- Colours are palette tokens of the design system (tag = tinted background + border, text in the same hue), never raw hex.
- Paste from a spreadsheet / CSV maps columns to fields; CSV/xlsx import creates a table with inferred types.

## 4. Server and agent

- Kind adapter `table` in `apps/server/src/artifacts/kinds` (ops table, validation, read/outline), like sheet and board.
- Agent tools with parity: `zorel_table_read` (schema + a page of records, filtered by a view or inline condition),
  `zorel_table_add` / `zorel_table_edit` / `zorel_table_remove` (records), `zorel_table_schema` (add/rename/retype field, option edits).
  Batch ops are atomic and capped (100), errors are `{index, code, message}`. A type change reports how many cells did not convert
  and requires `force` to drop them.
- Embeds: a view of a table can be embedded (ref target `{ kind: "view", id }`); the preview renders the first rows. Added to the
  `RefTarget` kinds and to `refs-index` once the kind exists.

## 5. Phases

1. **Core + grid**: table-core (model, JSON, Yjs, ops, tests), text / number / checkbox / date / select cells, one default view,
   New record, add field. Editor registered; list and shell work; agent read + add + edit.
2. **Views and filtering**: multiple views, filter, sort, search, hidden columns, column resize/reorder, record detail sheet.
3. **Rich types**: multi-select, person, url, long text with formatting; CSV/xlsx import and export; paste mapping.
4. **Relations and embeds**: relation field (links records of another table), embedded views, board/doc references to a table.
5. **Board and gallery views** (group by a select field), if wanted.

## 6. Decisions to confirm

- New kind `table` (recommended) versus "typed columns mode" inside the sheet.
- Name in the UI: "Tabela" / "Banco de dados" (the reference calls it a database). Recommendation: **Tabela**, keeping "Planilha" for the
  formula grid.
- Phase 1 scope above, with views and filters in phase 2.

## 7. Inline in docs (phase 1 BUILT 2026-12-07)

The document is the entry point: a table lives in the page like an inline database block. The `table` artifact (section 2) stays the
data source: its own live room, ops, agent tools, comments, versions and route are untouched; the doc only shows it.

- **Slash menu**: "Tabela" stays the simple text table (Markdown cells). "Tabela de dados" / "Data table" (`dataTable` in `slash.ts`)
  makes a NEW `table` artifact owned by the document (starter fields in the person's language, title "<document> · tabela", numbered
  from the second: "· tabela 2") and puts a `dataTable` block at the caret.
- **Owned child table**: `artifacts.parent_id` (migration `artifact_parent`, indexed; no foreign key, the writer trashes and deletes
  the children). `NewArtifact.parentId` is accepted only for a `table` and only by someone who EDITS a live document; the table takes
  the document's chat and project. `ArtifactMeta.parentId` is absent for every other artifact.
- **Inherited access, in ONE place** (`artifacts/levels.ts` `levelFor`): an owned artifact's level = max(its own level, the level of its
  document). Whoever edits the document edits the table, whoever views it views the table, nobody else sees it and a denied read
  is the same not-found as a missing id (nothing leaks). The table's own sharing can only widen it. One hop (a document is never owned).
  Every path (get, list, live socket, agent tools, refs) goes through `levelFor`, so there is no second rule to keep in sync.
- **Trash**: trashing or restoring the document moves its tables with it; deleting it for good deletes them.
- **Hidden from Artefatos**: `GET /api/artifacts` leaves owned artifacts out unless `owned=1`; a search (`q`) always finds them. The
  screen has a "Tabelas de documentos" chip (only owned tables). They still appear in the used-in panel of the table (the doc).
- **Block**: doc-core node `dataTable`, attrs `ref: { artifact, view? }`, rich mode only, atom, not draggable by itself (its inside is
  an editor; the gutter grip moves it). Markdown form = the embed line with a mark: `<!--zref:{"artifact":"<id>","as":"table"}-->`
  (one wire format; a plain reader keeps it as source; `view` is reserved for phase 2). Agent: `zorel_doc_read` lists
  `data table -> Title (table) [ok] id <table>`; `zorel_doc_edit` ops `data_table {table, after?, page?}` (resolved as the person) and
  `remove_data_table {table, page?}`; records are edited with the existing `zorel_table_*` tools. The used-in index counts the block.
- **Web**: `editors/doc/data-table/`: the block shows the table IN PLACE and editable (the table editor itself, not a preview card):
  strip (name edits in place, "Abrir como página", "..." menu: open as page, copy link, duplicate table, delete table), then toolbar
  (view tab, sort chip, search, fields menu, "Novo registro") and a grid with a fixed maximum height that scrolls inside (virtualised
  above 40 rows). One live room per table however many blocks show it (ref-counted `table-room.ts`); undo, presence and the
  table's own context menus are scoped to the table (the document's menu and comments stay off inside it); read-only unless the person
  edits both the document and the table. Loading is the shared `CenterSpinner` in a box of the same size. A table that is denied,
  gone or in the trash is the shared embed card of that state. "Delete table": in the owner document it trashes the table (confirm);
  elsewhere it only removes the block.
- **Shell**: an owned table's header breadcrumb is "Artefatos / <document> / <table>".
- Pasting a link to a table still makes an embed card (the explicit "view of an existing table" is phase 2). Moving or copying a block
  keeps its ref. Left out in phase 1: the block grip's own "Excluir" removes only the block (the table stays hidden in "Tabelas de
  documentos"); copying a whole document keeps pointing its blocks at the same tables; "Duplicar tabela" copies the last SAVED version.

Next phases: 2 = several saved views in one block (`view` in the ref) and a linked view of an existing table (pasted link or picker);
3 = board / gallery layouts, relations, formulas.
